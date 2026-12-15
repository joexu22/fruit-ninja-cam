import test from "node:test";
import assert from "node:assert/strict";
import { COMBO_WINDOW, SLOW, Throws, Practice, cut, stageFor, swipeAngle, trackCameraTip } from "../web/play.mjs";

const swipe = (x, y, dx, dy, duration = .04) => [
  { x, y, t: 1 },
  { x: x + dx, y: y + dy, t: 1 + duration },
];

const view = { width: 1280, height: 720, dw: 1280, dh: 720, ox: 0, oy: 0 };
const center = { x: 640, y: 360, r: 40 };
function hand(x, palm = x) {
  return { 0: { x: palm, y: .8 }, 9: { x: palm, y: .65 }, 8: { x, y: .5 } };
}

test("a camera jump repositions the blade without drawing or cutting across the gap", () => {
  const trail = [];
  trackCameraTip(trail, hand(.8), 0, view, 16);
  const tip = trackCameraTip(trail, hand(.2), 1 / 30, view, 16);
  assert.equal(tip.x, 1024); // mirrored
  assert.deepEqual(trail, [tip]);
  assert.equal(swipeAngle(trail, center, 450), null);
  trackCameraTip(trail, hand(.1), 2 / 30, view, 16);
  assert.equal(swipeAngle(trail, { ...center, x: 1100 }, 450), 0);
  assert.equal(swipeAngle(trail, center, 450), null);
});

test("fast camera sweeps, finger flicks and slower camera frames still cut", () => {
  for (const [a, b, dt] of [
    [hand(.6), hand(.4), 1 / 30],
    [hand(.65, .51), hand(.35, .49), 1 / 30],
    [hand(.65), hand(.35), 1 / 15],
  ]) {
    const trail = [];
    trackCameraTip(trail, a, 0, view, 16);
    trackCameraTip(trail, b, dt, view, 16);
    assert.equal(swipeAngle(trail, center, 450), 0);
  }
});

test("camera loss, cropped tips and stale frames restart with one safe point", () => {
  const crop = { ...view, width: 720, ox: -280 };
  for (const missing of [undefined, hand(.95)]) {
    const trail = [];
    trackCameraTip(trail, hand(.55), 0, crop, 16);
    assert.equal(trackCameraTip(trail, missing, .04, crop, 16), null);
    assert.deepEqual(trail, []);
    const tip = trackCameraTip(trail, hand(.45), .08, crop, 16);
    assert.equal(tip.x, 424);
    assert.deepEqual(trail, [tip]);
    trackCameraTip(trail, hand(.6), .4, crop, 16);
    assert.equal(trail.length, 1);
  }
});

test("only fast intersecting strokes count; Slow accepts a gentler swipe", () => {
  const apple = { x: 100, y: 100, r: 30 };
  const stroke = swipe(60, 100, 80, 0, .2);
  assert.equal(swipeAngle(stroke, apple, 450), null);
  assert.equal(swipeAngle(stroke, apple, 450 * SLOW), 0);
  assert.equal(swipeAngle(swipe(60, 140, 80, 0), apple, 450), null);
  assert.equal(swipeAngle(swipe(60, 100, 80, 0, 0), apple, 450), null);
  assert.deepEqual([1, 2, 3].map(n => cut(apple, 0, n).points), [10, 15, 20]);
});

test("warm-up, pairs and first bomb change one thing at a time", () => {
  const throws = new Throws();
  for (let n = 0; n < 4; n++) {
    assert.equal(throws.advance(n), false);
    assert.equal(throws.next(() => 0), "single");
  }
  assert.equal(throws.advance(4), true);
  assert.equal(throws.next(), "pair");
  assert.equal(throws.advance(6), false);
  assert.equal(throws.next(), "single");
  assert.equal(throws.advance(8), true);
  assert.equal(throws.next(() => 1), "bomb");
  assert.notEqual(throws.next(() => 0), "bomb");
  assert.notEqual(throws.next(() => 0), "bomb");
  assert.equal(throws.next(() => 0), "bomb");
  assert.equal(throws.stage.interval, stageFor(0).interval);
});

test("pace ramps in bounded steps, including when a pair crosses a threshold", () => {
  const throws = new Throws();
  throws.advance(13);
  assert.equal(throws.advance(15), true);
  assert.equal(throws.stage.level, 4);
  assert.ok(throws.stage.interval < stageFor(13).interval);
  assert.equal(throws.advance(19), false);
  assert.equal(throws.advance(20), true);
  assert.ok(Math.abs(stageFor(500).interval - .6) < 1e-8);
  assert.deepEqual(stageFor(500), stageFor(56));
});

function exercise(p, time, points = []) {
  p.layout(800, 600, 1);
  return p.update(time, points.at(-1), points, 450);
}

test("practice waits indefinitely for aim and a real slice; bomb mistakes retry", () => {
  const p = new Practice();
  exercise(p, 1000, [{ x: 10, y: 10 }]);
  assert.equal(p.step, 0);
  exercise(p, 2000, [{ x: 400, y: 270 }]);
  exercise(p, 3000, swipe(310, 270, 180, 0, 2));
  assert.equal(p.step, 1);
  assert.equal(exercise(p, 5000, swipe(310, 270, 180, 0))[0].points, 10);
  assert.equal(p.step, 2);
  assert.equal(exercise(p, 5001, swipe(640, 270, -500, 0))[0].bomb, true);
  assert.equal(p.retry, true);
  assert.equal(exercise(p, 5100, swipe(520, 170, 0, 160))[0].name, "Orange");
  // Ending on the safe marker cannot excuse passing through the bomb.
  assert.equal(exercise(p, 5101, swipe(280, 270, 240, 99))[0].bomb, true);
  assert.equal(p.step, 2);
  exercise(p, 5102, swipe(520, 170, 0, 160));
  exercise(p, 6000, [{ x: 520, y: 369 }]);
  assert.equal(p.step, 3);
});

test("a missed combo resets both targets; either direction can finish the lesson", () => {
  for (const direction of [-1, 1]) {
    const p = new Practice();
    p.step = 3;
    exercise(p, 1, swipe(200, 270, 140, 0));
    assert.equal(p.firstCut, 1);
    exercise(p, 2);
    assert.equal(p.retry, true);
    const events = exercise(p, 100, swipe(400 - direction * 200, 270, direction * 400, 0));
    assert.deepEqual(events.map(e => e.points), [10, 15]);
    assert.equal(p.done, true);
    assert.equal(new Practice().step, 0);
  }
});

test("Slow allows a 0.8s combo; resize keeps only the unsliced target", () => {
  assert.ok(Math.abs(COMBO_WINDOW / SLOW - .8) < 1e-8);
  const p = new Practice();
  p.step = 3;
  exercise(p, 0, swipe(620, 270, -140, 0));
  p.layout(360, 800, .6);
  assert.equal(p.fruits.length, 1);
  const f = p.fruits[0];
  assert.equal(f.name, "Watermelon");
  assert.equal(p.update(.75 * SLOW, null, swipe(f.x - 60, f.y, 120, 0), 450)[0].combo, 2);
  assert.equal(p.done, true);
});
