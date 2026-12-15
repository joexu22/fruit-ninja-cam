// Seconds in decoded audio, not MP3 packet timestamps. See docs/music.md.
function track(file, title, bpm, phase, startBeat, endBeat) {
  const period = 60 / bpm;
  const at = beat => phase + beat * period;
  // Splice a little before the attacks, at the same phase on each side.
  return { file, title, bpm, period, at, start: at(startBeat) - .06, end: at(endBeat) - .06 };
}

const dojo = track("dojo-chop.mp3", "Dojo Chop", 110, -.003, 16, 240);
const blade = track("blade-rhythm.mp3", "Blade Rhythm", 100, .735, 16, 208);
const bamboo = track("bamboo-slice.mp3", "Bamboo Slice", 180, .041, 224, 320);
const ninja = track("ninja-dojo.mp3", "Ninja Dojo", 140, .043, 256, 336);

// Let each phrase play across several skill stages. Reprises enter further in.
const sets = [
  { first: 1, track: dojo, cue: 32 },
  { first: 2, track: blade, cue: 32 },
  { first: 6, track: dojo, cue: 96 },
  { first: 8, track: blade, cue: 96 },
];

export function setFor(level) {
  return sets.findLast(set => level >= set.first);
}

// Give each chapter a recognizable hook. Ninja Dojo's denser late phrases
// should make the finale feel more urgent even though its BPM drops.
const chapters = [
  { track: dojo, cues: [32, 48, 64, 80] },
  { track: blade, cues: [32, 48, 64, 80] },
  { track: bamboo, cues: [232, 248, 272, 288] },
  { track: ninja, cues: [264, 272, 288, 296] },
];

export function campaignSet(number) {
  const { track, cues } = chapters[Math.floor((number - 1) / 4)];
  return { track, cue: cues[(number - 1) % 4] };
}

// Put the toss on the beat so players can anticipate it, then let them
// choose the most satisfying moment to cut anywhere along the arc.
// Active real seconds: neither the audio device nor the volume drives simulation.
// Accumulate ideal beat numbers, then round absolute targets, not each interval.
export class BeatClock {
  constructor(stage, pace, set = setFor(stage.level)) {
    this.pace = pace;
    this.set = set;
    this.pending = null;
    this.elapsed = 0;
    this.origin = .08;
    // Keep at least one second of runway even on the faster campaign songs.
    this.idealBeat = Math.max(2, Math.ceil(this.track.bpm / 60));
    this.stage = stage;
  }

  get track() { return this.set.track; }
  get nextAt() { return this.origin + Math.round(this.idealBeat) * this.track.period; }

  get position() {
    const { start, end, at } = this.track;
    return start + (at(this.set.cue) + this.elapsed - this.origin - start) % (end - start);
  }

  hold(seconds) {
    if (this.nextAt < this.elapsed + seconds) {
      this.idealBeat = Math.ceil((this.elapsed + seconds - this.origin) / this.track.period);
    }
  }

  advance(stage) {
    this.stage = stage;
    if (stage.level === 3) this.hold(1.25 / this.pace);
    const next = setFor(stage.level);
    if (next === this.set) return;
    // Preserve the queued throw across tempo changes. The new phrase's cue
    // lands on that throw, with a little lead time even after a very late hit.
    this.hold(.25);
    this.pending = next;
  }

  tick(dt) {
    this.elapsed += dt;
    if (this.pending && this.nextAt - this.elapsed <= .1) {
      this.origin = this.nextAt;
      this.idealBeat = 0;
      this.set = this.pending;
      this.pending = null;
    }
    const late = this.elapsed - this.nextAt;
    if (late < 0) return false;
    if (late > .1) {
      // A stall must never dump a backlog of fruit onto the next frame.
      this.hold(.6 / this.pace);
      return false;
    }
    this.idealBeat += this.stage.interval / (this.track.period * this.pace);
    return true;
  }
}

// Only sync() may start a source. Late fetches/decodes only fill the cache,
// so they can't revive a paused round or steal playback from another stage.
export class Music {
  buffers = new Map();
  source = null;
  volume = .35;
  muted = false;

  constructor(context, load = async file => {
    const response = await fetch(file);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return context.decodeAudioData(await response.arrayBuffer());
  }) {
    this.context = context;
    this.load = load;
    this.gain = context.createGain();
    this.gain.connect(context.destination);
  }

  mix(volume, muted) {
    this.volume = volume;
    this.muted = muted;
    this.gain.gain.setTargetAtTime(volume, this.context.currentTime, .015);
    if (muted || volume === 0) this.stop();
  }

  stop() {
    if (!this.source) return;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
  }

  async prepare(track) {
    this.buffers.set(track, null);
    try {
      const buffer = await this.load(track.file);
      if (!(buffer.duration >= track.end)) throw new Error("Incomplete soundtrack");
      // Keep loop length exact. Taper only the decoded samples immediately
      // inside the splice, well before the attack; never modify the MP3s.
      const start = Math.round(track.start * buffer.sampleRate);
      const end = Math.round(track.end * buffer.sampleRate);
      const fade = Math.round(.005 * buffer.sampleRate);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const samples = buffer.getChannelData(channel);
        samples[start - 1] = samples[end] = 0; // interpolation across fractional sample boundaries
        for (let i = 0; i < fade; i++) {
          samples[start + i] *= i / fade;
          samples[end - 1 - i] *= i / fade;
        }
      }
      this.buffers.set(track, buffer);
    } catch {
      this.buffers.set(track, false);
    }
  }

  sync(clock) {
    const ctx = this.context;
    if (this.muted || !this.volume || ctx.state !== "running") {
      this.stop();
      return "off";
    }
    const { track, position } = clock;
    if (clock.pending && !this.buffers.has(clock.pending.track)) this.prepare(clock.pending.track);
    if (this.source) {
      // Frame stalls can leave Web Audio ahead of the clamped physics clock.
      const drift = (ctx.currentTime - this.started) - (clock.elapsed - this.joined);
      if (this.clock === clock && this.track === track && Math.abs(drift) < .075) {
        if (clock.pending && clock.nextAt - clock.elapsed < .17 && !this.fading) {
          this.gain.gain.setTargetAtTime(0, ctx.currentTime, .01);
          this.fading = true;
        }
        return "playing";
      }
      this.stop();
    }
    if (!this.buffers.has(track)) this.prepare(track);
    const buffer = this.buffers.get(track);
    if (!buffer) return buffer === false ? "unavailable" : "loading";
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = track.start;
      source.loopEnd = track.end;
      source.connect(this.gain);
      this.started = ctx.currentTime;
      this.joined = clock.elapsed;
      this.clock = clock;
      this.track = track;
      this.fading = false;
      this.gain.gain.cancelScheduledValues(this.started);
      this.gain.gain.setValueAtTime(0, this.started);
      this.gain.gain.linearRampToValueAtTime(this.volume, this.started + .04);
      source.start(this.started, position);
      this.source = source;
      return "playing";
    } catch {
      this.buffers.set(track, false);
      return "unavailable";
    }
  }
}
