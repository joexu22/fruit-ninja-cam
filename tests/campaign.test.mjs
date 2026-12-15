import test from "node:test";
import assert from "node:assert/strict";
import { LevelRun, Progress, levels } from "../web/campaign.mjs";
import { SLOW, throwInterval } from "../web/play.mjs";

test("16 distinct patterns teach singles, pairs, rests and guarded cuts in order", () => {
  assert.equal(levels.length, 16);
  assert.equal(new Set(levels.map(s => s.pattern)).size, 16);
  assert.deepEqual(levels.map(s => s.goal), [5,7,9,11,11,13,14,15,16,17,18,19,20,21,23,25]);
  for (const [i, stage] of levels.entries()) {
    assert.equal(stage.level, i + 1);
    assert.match(stage.pattern, /^[CLRPABF]{2}/);
    assert.equal(/[PAFB]/.test(stage.pattern), i >= 2);
    assert.equal(/[X<>]/.test(stage.pattern), i >= 4);
    assert.equal(/[<>]/.test(stage.pattern), i >= 8);
    assert.ok(stage.interval >= .6 && stage.interval <= (levels[i - 1]?.interval ?? 1.4));
    assert.ok(stage.interval >= throwInterval(i < 14 ? Math.floor(i / 2) : i - 7));
  }
  // A single 140 BPM beat is shorter than the 600 ms safety minimum.
  assert.equal(levels.at(-1).interval, 2 * (60 / 140));
});

test("optional bombs ramp from 15% to 50% per slot without crowding mandatory waves", () => {
  const baseline = [0, 0, 0, 0, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 5, 5];
  for (const stage of levels) {
    const { extraBombChance: chance, level } = stage;
    assert.equal(chance, level < 9 ? 0 : (15 + 5 * (level - 9)) / 100);
    assert.ok(chance <= .5);
    for (const roll of [chance, chance - .001]) {
      let rolls = 0, bombs = 0, safe = 0, sliced = 0;
      const run = new LevelRun(stage, 1, () => { rolls++; return roll; });
      while (sliced < stage.goal) {
        const wave = run.tick(run.clock.nextAt - run.clock.elapsed, [], sliced);
        if (wave[0].bomb) {
          assert.ok(safe >= 2, `level ${level}: ${safe} safe throws before bomb`);
          safe = 0;
          bombs++;
        } else safe++;
        sliced += wave.filter(item => !item.bomb).length;
      }
      assert.equal(rolls, level < 9 ? 0 : 2);
      assert.equal(bombs, baseline[level - 1] + (roll < chance ? rolls : 0));
    }
  }
});

test("a bonus warning survives blocked beats without rerolling and never appears behind the last fruit", () => {
  const stage = levels[8];
  let rolls = 0;
  const run = new LevelRun(stage, 1, () => rolls++ === 0 ? 0 : 1);
  const beat = (flying = [], sliced = 0) => run.tick(run.clock.nextAt - run.clock.elapsed, flying, sliced);
  for (let i = 0; i < 5; i++) beat();
  assert.equal(run.warning, "Next: Bomb · Let it fall");
  assert.deepEqual(beat([{}]), []);
  assert.deepEqual(beat([{}]), []);
  assert.equal(run.warning, "Next: Bomb · Let it fall");
  assert.equal(beat()[0].bomb, true);
  assert.equal(rolls, 1);
  for (let i = 0; i < 4; i++) beat();
  beat([], stage.goal - 1);
  assert.equal(run.warning, "");
  assert.equal(rolls, 1);
  assert.equal(beat([], stage.goal - 1)[0].bomb, false);
});

test("each quota is reachable with every bonus bomb at either pace, even after two misses", () => {
  for (const stage of levels) {
    for (const pace of [1, SLOW]) {
      const run = new LevelRun(stage, pace, () => 0);
      const { clock } = run;
      const { track } = clock;
      assert.equal(track.bpm, [110, 100, 180, 140][Math.floor((stage.level - 1) / 4)]);
      assert.ok(clock.nextAt >= 1);
      let sliced = 0, misses = 0, last = 0;
      const flying = [];
      while (clock.elapsed < 100 && sliced < stage.goal) {
        const scheduled = clock.nextAt;
        const warning = run.warning;
        const wave = run.tick(.017, flying, sliced);
        if (wave.length) {
          assert.ok(clock.elapsed >= scheduled && clock.elapsed - scheduled < .017);
          const beat = (clock.position - (clock.elapsed - scheduled) - track.at(0)) / track.period;
          assert.ok(Math.abs(beat - Math.round(beat)) < 1e-7);
          assert.ok(scheduled - last >= .6 - 1e-8);
          assert.ok(wave.length <= 2 && flying.length + wave.length <= 4);
          assert.ok(!flying.some(f => f.bomb));
          if (wave[0].bomb) {
            assert.match(warning, /^Next: Bomb/);
            assert.ok((scheduled - last) * pace >= 1.25 - 1e-8);
            assert.equal(flying.length, 0);
            if (wave[1]) assert.ok(Math.abs(wave[0].x - wave[1].x) > .5);
          }
          last = scheduled;
          for (const item of wave) {
            const miss = !item.bomb && misses < 2;
            if (miss) misses++;
            flying.push({ ...item, miss, until: clock.elapsed + (item.bomb || miss ? 2 : .8) / pace });
          }
        }
        for (let i = flying.length - 1; i >= 0; i--) {
          if (flying[i].until > clock.elapsed) continue;
          const [f] = flying.splice(i, 1);
          if (!f.bomb && !f.miss) sliced++;
        }
        assert.ok(sliced + flying.filter(f => !f.bomb).length <= stage.goal);
      }
      assert.equal(sliced, stage.goal, stage.title);
      assert.equal(misses, 2);
      assert.deepEqual(run.tick(clock.nextAt - clock.elapsed, [], sliced), []);
    }
  }
});

test("retry and next level get independent clocks, opening waves and no queued bomb", () => {
  const failed = new LevelRun(levels[4], 1);
  const launch = run => run.tick(run.clock.nextAt - run.clock.elapsed, [], 0);
  for (let i = 0; i < 4; i++) launch(failed);
  assert.match(failed.warning, /^Bomb/);
  const frozen = failed.clock.position;
  for (const stage of [levels[4], levels[5]]) {
    const fresh = new LevelRun(stage, 1);
    assert.equal(fresh.warning, "");
    assert.equal(fresh.clock.elapsed, 0);
    assert.ok(fresh.clock.nextAt > 1);
    assert.ok(launch(fresh).every(f => !f.bomb));
    assert.equal(failed.clock.position, frozen);
  }
});

test("failure records score only; clears persist, replays never skip or relock, reset starts clean", () => {
  let progress = new Progress();
  progress.record(2, false, 999, true);
  progress.record(1, false, 40, false);
  assert.equal(progress.unlocked, 1);
  assert.equal(progress.best(2, false), 0);
  assert.equal(progress.best(1, false), 40);
  for (const { level, goal } of levels) {
    progress.record(level, true, goal * 10, true);
    progress.record(1, true, 10, true);
    progress = new Progress(JSON.stringify(progress));
    assert.equal(progress.cleared, level);
    assert.equal(progress.unlocked, Math.min(16, level + 1));
    assert.equal(progress.best(level, true), goal * 10);
    assert.equal(progress.best(1, false), 40);
  }
  for (const saved of [undefined, "null", "{", '{"cleared":-1}', '{"cleared":17}', '{"cleared":1.5}']) {
    const fresh = new Progress(saved);
    assert.equal(fresh.unlocked, 1);
    assert.equal(fresh.best(1, false), 0);
  }
});
