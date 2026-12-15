import test from "node:test";
import assert from "node:assert/strict";
import { SLOW, stageFor } from "../web/play.mjs";
import { LevelRun, levels } from "../web/campaign.mjs";
import { BeatClock, Music, campaignSet, setFor } from "../web/rhythm.mjs";

function near(a, b, tolerance = 1e-8) {
  assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
}

test("Fibonacci ramp preserves the warm-up, changes every six slices and saturates", () => {
  assert.deepEqual([0, 4, 8].map(n => stageFor(n).interval), [1.4, 1.4, 1.4]);
  let last = 1.4;
  for (const [i, weight] of [1, 2, 3, 5, 8, 13, 21, 34].entries()) {
    const stage = stageFor(14 + i * 6);
    near(stage.interval, 1.4 - .8 * Math.sqrt(weight / 34));
    assert.ok(stage.interval < last && stage.interval >= .6);
    assert.deepEqual(stageFor(19 + i * 6), stage);
    last = stage.interval;
  }
  assert.deepEqual(stageFor(1e9), stageFor(56));
});

test("Endless keeps its original two decoded grids and loop endpoints", () => {
  for (const [level, phase, bpm, beats] of [[1, -.003, 110, 224], [2, .735, 100, 192]]) {
    const { track } = setFor(level);
    near(track.at(32), phase + 32 * 60 / bpm);
    near(track.end - track.start, beats * 60 / bpm);
    assert.ok(track.start > 0 && track.end < 135);
  }
  assert.equal(setFor(6).track, setFor(1).track);
  assert.equal(setFor(11).track, setFor(2).track);
  assert.notEqual(setFor(8).cue, setFor(2).cue);
});

test("campaign cues and launches stay on the measured grid across chapter loops", () => {
  const chapters = [
    ["dojo-chop.mp3", 110, -.003, 16, 240, [32, 48, 64, 80]],
    ["blade-rhythm.mp3", 100, .735, 16, 208, [32, 48, 64, 80]],
    ["bamboo-slice.mp3", 180, .041, 224, 320, [232, 248, 272, 288]],
    ["ninja-dojo.mp3", 140, .043, 256, 336, [264, 272, 288, 296]],
  ];
  for (const [i, stage] of levels.entries()) {
    const [file, bpm, phase, first, end, cues] = chapters[Math.floor(i / 4)];
    const { track, cue } = campaignSet(stage.level);
    assert.equal(track.file, file);
    assert.equal(cue, cues[i % 4]);
    near(track.start, phase + first * 60 / bpm - .06);
    near(track.end, phase + end * 60 / bpm - .06);
    for (const pace of [1, SLOW]) {
      const { clock } = new LevelRun(stage, pace);
      near(clock.position, phase + cue * 60 / bpm - .08);
      let previous = 0, wraps = 0;
      for (let n = 0; n < 400; n++) {
        const at = clock.nextAt;
        const before = clock.position;
        assert.ok(at - previous >= .6 - 1e-8);
        assert.ok(clock.tick(at - clock.elapsed + .002));
        if (clock.position < before) wraps++;
        assert.ok(clock.position >= track.start && clock.position < track.end);
        const pulse = (clock.position - .002 - phase) * bpm / 60;
        near(pulse, Math.round(pulse));
        previous = at;
      }
      assert.ok(wraps >= 2);
    }
  }
});

test("long runs stay on-grid through loops without frame or rounding drift, including Slow", () => {
  for (const n of [0, 4, 14, 26, 32, 38, 50, 56]) {
    for (const pace of [1, SLOW]) {
      const stage = stageFor(n);
      const clock = new BeatClock(stage, pace);
      const { period, start, end } = clock.track;
      const first = clock.nextAt;
      let previous = 0, count = 0, wraps = 0;
      for (let i = 0; i < 16000; i++) {
        const dt = [.013, .026, .018, .022][i % 4];
        const scheduled = clock.nextAt, position = clock.position;
        const due = clock.tick(dt);
        if (position > clock.position) wraps++;
        assert.ok(clock.position >= start && clock.position < end);
        if (!due) continue;
        assert.ok(clock.elapsed >= scheduled && clock.elapsed - scheduled <= dt + 1e-8);
        assert.ok(scheduled - previous >= .6 - 1e-8);
        const beat = (clock.position - (clock.elapsed - scheduled) - clock.track.at(0)) / period;
        near(beat, Math.round(beat));
        near(scheduled, first + count * stage.interval / pace, period / 2 + 1e-8);
        previous = scheduled;
        count++;
      }
      assert.ok(wraps >= 2 && count > 150);
    }
  }
});

test("switch at the queued beat, respect the first bomb warning and skip missed deadlines", () => {
  const clock = new BeatClock(stageFor(0), SLOW);
  clock.tick(clock.nextAt);
  const queued = clock.nextAt;
  clock.advance(stageFor(4));
  assert.equal(clock.track.title, "Dojo Chop");
  assert.equal(clock.pending.track.title, "Blade Rhythm");
  assert.equal(clock.tick(queued - clock.elapsed - .07), false);
  near(clock.nextAt, queued);
  assert.equal(clock.track.title, "Blade Rhythm");
  assert.equal(clock.tick(.071), true);
  near(clock.position, clock.track.at(32) + .001);
  clock.tick(clock.nextAt - clock.elapsed - .02);
  clock.advance(stageFor(8));
  assert.ok(clock.nextAt - clock.elapsed >= 1.25 / SLOW);
  assert.equal(clock.tick(30), false);
  assert.ok(clock.nextAt - clock.elapsed >= .6 / SLOW);
  assert.equal(clock.tick(0), false);
});

function fakeDevice() {
  const live = new Set();
  const gain = { setTargetAtTime() {}, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} };
  const context = {
    currentTime: 0, state: "running",
    createGain: () => ({ gain, connect() {} }),
    createBufferSource: () => ({
      connect() {}, disconnect() {},
      start(t, offset) { this.offset = offset; live.add(this); },
      stop() { live.delete(this); },
    }),
  };
  return { context, live };
}

test("campaign handoffs, pause, mute, clear and retry use only the current level source", async () => {
  const { context, live } = fakeDevice();
  const music = new Music(context, async () => ({ duration: 158 }));
  for (const level of [4, 5, 8, 9, 12, 13, 13, 16]) {
    const { clock } = new LevelRun(levels[level - 1], 1);
    if (!music.buffers.has(clock.track)) await music.prepare(clock.track);
    assert.equal(music.sync(clock), "playing");
    near(music.source.offset, clock.track.at(clock.set.cue) - .08);
    assert.equal(live.size, 1);
    clock.tick(.4);
    music.stop();
    context.currentTime += 5;
    assert.equal(live.size, 0);
    music.sync(clock);
    near(music.source.offset, clock.position);
    music.mix(.35, true);
    assert.equal(music.sync(clock), "off");
    assert.ok(clock.tick(clock.nextAt - clock.elapsed + .001));
    music.mix(.35, false);
    music.sync(clock);
    near(music.source.offset, clock.position);
    assert.equal(live.size, 1);
    music.stop();
    assert.equal(live.size, 0);
  }
});

test("missing Bamboo and truncated Ninja play silently without shifting a launch", async () => {
  const { context, live } = fakeDevice();
  const music = new Music(context, async file => {
    if (file === "bamboo-slice.mp3") throw new Error("404");
    return { duration: 130 };
  });
  for (const level of [9, 13]) {
    const run = new LevelRun(levels[level - 1], 1);
    const first = run.clock.nextAt;
    await music.prepare(run.clock.track);
    assert.equal(music.sync(run.clock), "unavailable");
    assert.ok(run.tick(first, [], 0).length);
    assert.equal(live.size, 0);
  }
});

test("the decoded stereo splice reaches zero without moving or fading the beat", async () => {
  const { context } = fakeDevice();
  const track = setFor(2).track;
  const samples = [new Float32Array(140000).fill(1), new Float32Array(140000).fill(-1)];
  const music = new Music(context, async () => ({
    duration: 140, sampleRate: 1000, numberOfChannels: 2, getChannelData: i => samples[i],
  }));
  await music.prepare(track);
  for (const pcm of samples) {
    near(pcm[Math.round(track.start * 1000)], 0);
    near(pcm[Math.round(track.end * 1000) - 1], 0);
    near(Math.abs(pcm[Math.round(track.at(16) * 1000)]), 1);
  }
});

test("pause, resync, mute, transition, loop, restart and exit own at most one source", async () => {
  const { context, live } = fakeDevice();
  const music = new Music(context, async () => ({ duration: 140 }));
  const clock = new BeatClock(stageFor(0), 1);
  await music.prepare(clock.track);
  await music.prepare(setFor(2).track);
  assert.equal(music.sync(clock), "playing");
  const first = music.source;
  assert.equal(first.loop, true);
  near(first.loopEnd, clock.track.end);
  context.currentTime += .04;
  clock.tick(.04);
  music.sync(clock);
  assert.equal(music.source, first);
  music.stop();
  context.currentTime += 7;
  music.sync(clock);
  near(music.source.offset, clock.position);
  music.mix(.5, true);
  clock.tick(.33);
  assert.equal(music.sync(clock), "off");
  assert.equal(live.size, 0);
  music.mix(.5, false);
  music.sync(clock);
  near(music.source.offset, clock.position);
  clock.advance(stageFor(4));
  clock.tick(clock.nextAt - clock.elapsed + .005);
  music.sync(clock);
  assert.equal(live.size, 1);
  near(music.source.loopStart, setFor(2).track.start);
  const previous = music.source;
  context.currentTime += 1; // device outran the clamped simulation
  music.sync(clock);
  assert.notEqual(music.source, previous);
  near(music.source.offset, clock.position);
  const replay = new BeatClock(stageFor(0), 1);
  music.sync(replay);
  assert.equal(live.size, 1);
  near(music.source.offset, first.offset);
  music.stop();
  music.stop();
  assert.equal(live.size, 0);
});

test("blocked device, zero volume, late decode and missing audio do not gate throws", async () => {
  const { context, live } = fakeDevice();
  let resolve;
  const music = new Music(context, () => new Promise(done => { resolve = done; }));
  const clock = new BeatClock(stageFor(0), 1);
  context.state = "suspended";
  assert.equal(music.sync(clock), "off");
  context.state = "running";
  music.mix(0, false);
  assert.equal(music.sync(clock), "off");
  assert.equal(music.buffers.size, 0);
  music.mix(.3, false);
  assert.equal(music.sync(clock), "loading");
  music.stop();
  resolve({ duration: 143 });
  await Promise.resolve();
  assert.equal(live.size, 0);
  const silent = new Music(context, async () => { throw new Error("offline"); });
  assert.equal(silent.sync(clock), "loading");
  await Promise.resolve();
  assert.equal(silent.sync(clock), "unavailable");
  assert.equal(clock.tick(clock.nextAt), true);
  assert.equal(live.size, 0);
});
