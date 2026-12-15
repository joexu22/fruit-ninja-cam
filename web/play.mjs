// The play clock runs at 75% speed on Slow. Input timestamps stay in real seconds.
export const COMBO_WINDOW = .6;
export const SLOW = .75;

// Keep the onboarding milestones. Spend a fixed 0.8-second interval budget
// using Fibonacci weights; the square root softens the final jumps.
const RAMP = [1, 2, 3, 5, 8, 13, 21, 34];

export function throwInterval(tier) {
  if (tier === 0) return 1.4;
  const weight = RAMP[Math.min(tier, RAMP.length) - 1];
  return Math.max(.6, 1.4 - .8 * Math.sqrt(weight / RAMP.at(-1)));
}

export function stageFor(sliced) {
  if (sliced < 4) return { level: 1, interval: 1.4, title: "Warm-up" };
  if (sliced < 8) return { level: 2, interval: 1.4, title: "Pairs unlocked! Sweep through both" };
  if (sliced < 14) return { level: 3, interval: 1.4, title: "Bombs ahead! Let them fall" };
  // From here on, change only the interval between throws.
  const index = Math.min(RAMP.length - 1, Math.floor((sliced - 14) / 6));
  const interval = throwInterval(index + 1);
  return { level: 4 + index, interval, title: index === RAMP.length - 1 ? "Top speed!" : "Faster throws!" };
}

export class Throws {
  stage = stageFor(0);
  sincePair = 0;
  sinceBomb = 0;
  bombIntroduced = false;

  advance(sliced) {
    const next = stageFor(sliced);
    if (next.level === this.stage.level) return false;
    this.stage = next;
    return true;
  }

  next(random = Math.random) {
    const level = this.stage.level;
    if (level >= 3 && (!this.bombIntroduced || (this.sinceBomb >= 2 && random() < .24))) {
      this.bombIntroduced = true;
      this.sinceBomb = 0;
      return "bomb";
    }
    this.sinceBomb++;
    if (level >= 2 && this.sincePair >= 2) {
      this.sincePair = 0;
      return "pair";
    }
    this.sincePair++;
    return "single";
  }
}

// Mirror the original camera frame, using the same cover crop as the portrait.
export function trackCameraTip(trail, hand, t, view, maxPoints) {
  const { dw, dh, ox, oy, width, height } = view;
  const finger = hand?.[8], wrist = hand?.[0], knuckle = hand?.[9];
  const x = ox + (1 - finger?.x) * dw, y = oy + finger?.y * dh;
  if (!(x >= 0 && x <= width && y >= 0 && y <= height) || !wrist || !knuckle) {
    trail.length = 0;
    return null;
  }

  // A finger can flick quickly around a steady palm. Only break the stroke
  // when both jump, allowing more travel between slower camera samples.
  const palmX = (wrist.x + knuckle.x) * dw / 2;
  const palmY = (wrist.y + knuckle.y) * dh / 2;
  const prev = trail.at(-1);
  if (prev) {
    const dt = t - prev.t;
    const limit = Math.min(dw, dh) * Math.min(.65, .3 + 4.5 * dt);
    if (dt <= 0 || dt > .25 ||
        (Math.hypot(x - prev.x, y - prev.y) > limit &&
         Math.hypot(palmX - prev.palmX, palmY - prev.palmY) > limit)) {
      trail.length = 0;
    }
  }
  const point = { x, y, t, palmX, palmY };
  trail.push(point);
  if (trail.length > maxPoints) trail.shift();
  return point;
}

export function swipeAngle(trail, fruit, minSpeed) {
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i];
    const dt = b.t - a.t;
    const dx = b.x - a.x, dy = b.y - a.y;
    const distance = Math.hypot(dx, dy);
    if (dt <= 0 || distance < minSpeed * dt) continue;
    const projection = ((fruit.x - a.x) * dx + (fruit.y - a.y) * dy) / (distance * distance);
    const u = Math.max(0, Math.min(1, projection));
    if (Math.hypot(a.x + dx * u - fruit.x, a.y + dy * u - fruit.y) <= fruit.r) return Math.atan2(dy, dx);
  }
  return null;
}

export function cut(fruit, angle, combo) {
  return { ...fruit, angle, combo, points: 10 + (combo - 1) * 5 };
}

export const lessons = ["Aim", "First slice", "Dodge", "Combo"];

// Practice uses stationary targets. Only a successful gesture advances a step.
// The combo window limits a *pair*, never the time available to practice.
export class Practice {
  step = 0;
  retry = false;
  firstCut = null;
  fruits = [];
  ring = null;

  get done() { return this.step === lessons.length; }

  layout(width, height, scale) {
    const x = width / 2, y = height * (height < 370 ? .41 : .45);
    const r = Math.round(Math.min(width * .095, height * .1, 62 * scale));
    const gap = Math.min(width * .18, r * 2);
    const target = (name, dx = 0) => ({
      name, x: x + dx, y, r, rot: 0, vx: 0, vy: 0, isBomb: name === "BOMB",
    });
    this.ring = null;
    this.fruits = [];
    if (this.step === 0) this.ring = { x, y, r };
    if (this.step === 1) this.fruits = [target("Apple")];
    if (this.step === 2) {
      this.fruits = [target("BOMB", -gap)];
      if (this.firstCut === null) this.fruits.push(target("Orange", gap));
      else this.ring = { x: x + gap, y: y + r * 1.65, r: r * .63 };
    }
    if (this.step === 3) {
      this.fruits = [target("Watermelon", -gap), target("Lemon", gap)];
      if (this.firstCut !== null) this.fruits.splice(this.firstIndex, 1);
    }
  }

  advance() {
    this.step++;
    this.retry = false;
    this.firstCut = null;
  }

  update(time, tip, trail, minSpeed) {
    if (this.step === 3 && this.firstCut !== null && time - this.firstCut > COMBO_WINDOW) {
      this.retry = true;
      this.firstCut = null;
      return [];
    }
    const events = [];
    for (const [i, fruit] of this.fruits.entries()) {
      const angle = swipeAngle(trail, fruit, minSpeed);
      if (angle === null) continue;
      // The bomb is tested first and stays armed until the player reaches safety.
      if (fruit.isBomb) {
        this.firstCut = null;
        this.retry = true;
        return [{ ...fruit, bomb: true }];
      }
      this.retry = false;
      const combo = this.firstCut === null ? 1 : 2;
      events.push(cut(fruit, angle, combo));
      if (this.step === 1 || combo === 2) {
        this.advance();
        break;
      }
      this.firstCut = time;
      this.firstIndex = i;
    }
    // Check the full stroke for bomb contact before accepting its endpoint.
    if (this.ring && tip && Math.hypot(tip.x - this.ring.x, tip.y - this.ring.y) <= this.ring.r) {
      this.advance();
    }
    return events;
  }
}
