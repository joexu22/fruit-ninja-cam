import { throwInterval } from "./play.mjs";
import { BeatClock, campaignSet } from "./rhythm.mjs";

// One symbol per launch. Positions are fractions of the playfield, not pixels.
const fruit = (x, vx = 0) => ({ x, vx, bomb: false });
const bomb = x => ({ x, vx: 0, bomb: true });
const waves = {
  C: [fruit(.5)],
  L: [fruit(.23, .08)],
  R: [fruit(.77, -.08)],
  P: [fruit(.36), fruit(.64)],
  F: [fruit(.38, -.085), fruit(.62, .085)],
  A: [fruit(.15, .06), fruit(.41, .06)],
  B: [fruit(.59, -.06), fruit(.85, -.06)],
  X: [bomb(.5)],
  "<": [bomb(.22), fruit(.78)],
  ">": [bomb(.78), fruit(.22)],
};

// A quota gives every player a visible finish line. Combos are a reason to
// replay a favorite pattern, not a hurdle to unlocking the next one.
export const levels = [
  // Name, fruit quota, Fibonacci tier, repeated choreography.
  ["First Pick",      5, 0, "CCLCR"],
  ["Side Step",       7, 0, "LRLRCC"],
  ["Double Dip",      9, 1, "CLPRCP"],
  ["Fan Dance",      11, 1, "LFRP"],
  ["Hold Fire",      11, 2, "LRCXCP"],
  ["Twin Peaks",     13, 2, "CABXRC"],
  ["Switchback",     14, 3, "RAXLBF"],
  ["Firebreak",      15, 3, "PFCXABX"],
  // An optional solo bomb (?) breaks the habit of sweeping every beat.
  // Two safe throws on each side give the player time to find the rhythm again.
  ["Keep Right",     16, 4, "CR<BL?"],
  ["Keep Left",      17, 4, "CL>AR?"],
  ["Split Decision", 18, 5, "AL<BR?CL>"],
  ["Crosswinds",     19, 5, "RF>LP?BR<"],
  ["Quickstep",      20, 6, "LRXCB?AR>"],
  ["Wild Harvest",   21, 6, "FL<RA?CL>"],
  ["Last Lantern",   23, 7, "AL>RC?PLXLR<"],
  ["Grove Master",   25, 8, "LR<AP?CB>CFX"],
].map(([title, goal, tier, pattern], index) => {
  const level = index + 1;
  const { period } = campaignSet(level).track;
  // Even on a faster replacement track, no rounded gap may dip below 600 ms.
  const minBeats = Math.max(level < 13 ? 2 : 1, Math.ceil(.6 / period));
  return {
    level, title, goal, pattern,
    extraBombChance: level < 9 ? 0 : Math.min(50, 15 + (level - 9) * 5) / 100,
    interval: Math.max(throwInterval(tier), minBeats * period),
  };
});

const warnings = { X: "Bomb · Let it fall", "<": "Bomb left · Slice right", ">": "Bomb right · Slice left" };

export class LevelRun {
  index = 0;
  activeWarning = "";

  constructor(stage, pace, random = Math.random) {
    this.stage = stage;
    this.random = random;
    this.clock = new BeatClock(stage, pace, campaignSet(stage.level));
  }

  get symbol() {
    const token = this.stage.pattern[this.index];
    return token === "?" ? "X" : token;
  }
  get warning() {
    if (this.activeWarning) return this.activeWarning;
    return warnings[this.symbol] ? `Next: ${warnings[this.symbol]}` : "";
  }

  tick(dt, flying, sliced) {
    if (!flying.length) this.activeWarning = "";
    if (!this.clock.tick(dt)) return [];
    const remaining = this.stage.goal - sliced - flying.length;
    // Never mix a hazard wave with adjacent throws. Busy beats are skipped,
    // not queued. Reserve the last cuts for fruit already in the air.
    if (remaining <= 0 || flying.length >= 3 || (this.warning && flying.length)) return [];
    const symbol = this.symbol;
    this.activeWarning = warnings[symbol] || "";
    const { pattern, extraBombChance } = this.stage;
    this.index = (this.index + 1) % pattern.length;
    const wave = this.activeWarning ? waves[symbol] : waves[symbol].slice(0, remaining);
    const upcoming = pattern[this.index];
    if (upcoming === "?" || warnings[upcoming]) {
      // Decide once, before the warning. Busy beats and tracking pauses can't
      // reroll a hazard. Never announce one behind the last required fruit.
      if (wave.length === remaining || (upcoming === "?" && this.random() >= extraBombChance)) {
        this.index = (this.index + 1) % pattern.length;
      } else this.clock.hold(1.25 / this.clock.pace);
    }
    return wave;
  }
}

// A contiguous clear count means replays can't skip a level or relock one.
export class Progress {
  constructor(saved) {
    let data;
    try { data = JSON.parse(saved); } catch { /* Missing or invalid save. */ }
    this.cleared = Number.isInteger(data?.cleared) && data.cleared >= 0 && data.cleared <= levels.length
      ? data.cleared : 0;
    this.scores = {};
    for (const { level } of levels) {
      for (const pace of ["slow", "standard"]) {
        const key = `${level}-${pace}`;
        const score = data?.scores?.[key];
        if (Number.isSafeInteger(score) && score > 0) this.scores[key] = score;
      }
    }
  }

  get unlocked() { return Math.min(this.cleared + 1, levels.length); }

  best(level, slow) {
    return this.scores[`${level}-${slow ? "slow" : "standard"}`] || 0;
  }

  record(level, slow, score, won) {
    if (!levels[level - 1] || level > this.unlocked) return;
    if (won) this.cleared = Math.max(this.cleared, level);
    if (score > this.best(level, slow)) this.scores[`${level}-${slow ? "slow" : "standard"}`] = score;
  }
}
