import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CameraFrames, Portrait } from "../web/portrait.mjs";

test("the bundled square FP16 segmenter matches the published model card", () => {
  const bytes = readFileSync(new URL("../web/selfie_segmenter.tflite", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),
    "191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b");
});

const video = { videoWidth: 1280, videoHeight: 720 };

test("hand inference follows camera frames, not display refresh or playback time", () => {
  const gate = new CameraFrames();
  let decoded = 1;
  const source = { ...video, readyState: 2, getVideoPlaybackQuality: () => ({ totalVideoFrames: decoded }) };
  let calls = 0;
  for (let i = 0; i < 120; i++) {
    source.currentTime = i / 120;
    if (i % 8 === 0) decoded++;
    if (gate.take(source, i * 1000 / 120)) calls++;
  }
  assert.equal(calls, 15);
  assert.equal(gate.take(source, 1500), false);
});

test("missing and zero camera counters use bounded playback-time sampling", () => {
  for (const counter of [undefined, () => ({ totalVideoFrames: 0 })]) {
    const gate = new CameraFrames();
    const source = { ...video, readyState: 1, getVideoPlaybackQuality: counter };
    assert.equal(gate.take(source, 0), false);
    source.readyState = 2;
    let calls = 0;
    for (let ms = 0; ms < 1000; ms += 5) {
      source.currentTime = ms / 1000;
      if (gate.take(source, ms)) calls++;
    }
    assert.equal(calls, 30);
    assert.equal(gate.take(source, 1000), true); // latest frame from the last occupied slot
    assert.equal(gate.take(source, 2000), false);
  }
});

function fixture(t) {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const messages = [];
  const original = { Worker: globalThis.Worker, OffscreenCanvas: globalThis.OffscreenCanvas };
  globalThis.Worker = class {
    postMessage(data) { messages.push(data); }
    terminate() { this.stopped = true; }
    reply(data) { this.onmessage({ data }); }
  };
  globalThis.OffscreenCanvas = class {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() {
      return {
        canvas: this, clearRect() {}, putImageData() {},
        drawImage(source) { this.canvas.draw = [source, this.globalCompositeOperation]; },
      };
    }
    transferToImageBitmap() { return { width: this.width, height: this.height }; }
  };
  const portrait = new Portrait("runtime");
  t.after(() => {
    portrait.close();
    Object.assign(globalThis, original);
  });
  return { portrait, worker: portrait.worker, messages, advance: ms => { now += ms; } };
}

test("only one small frame in flight; matched cutouts expire and submissions are capped", t => {
  const { portrait, worker, messages, advance } = fixture(t);
  portrait.capture(video);
  assert.deepEqual(messages, [{ vision: "runtime" }]);
  assert.equal(portrait.image, null);
  worker.reply({ ready: true });
  portrait.capture(video);
  advance(10);
  worker.reply({ matte: {} });
  const image = portrait.image;
  assert.deepEqual([image.width, image.height], [768, 432]);
  assert.deepEqual(image.draw, [portrait.snapshot.canvas, "source-in"]);
  assert.deepEqual(messages[1].frame, { width: 256, height: 256 });
  portrait.capture(video);
  assert.equal(messages.length, 2);
  advance(40);
  portrait.capture(video);
  advance(60);
  portrait.capture(video);
  assert.equal(messages.length, 3);
  advance(71);
  assert.equal(portrait.image, null);
});

test("pause invalidates pending work, resume gets fresh pixels, stop ignores late replies", t => {
  const { portrait, worker, advance } = fixture(t);
  worker.reply({ ready: true });
  portrait.capture(video);
  portrait.reset();
  worker.reply({ matte: {} });
  assert.equal(portrait.image, null);
  advance(60);
  portrait.capture(video);
  worker.reply({ matte: {} });
  assert.ok(portrait.image);
  portrait.close();
  worker.reply({ ready: true });
  assert.equal(worker.stopped, true);
  assert.equal(portrait.status, "closed");
  assert.equal(portrait.image, null);
});

test("missing model or worker failure leaves no camera layer", t => {
  const { portrait, worker } = fixture(t);
  worker.reply({ failed: true });
  assert.equal(portrait.status, "unavailable");
  assert.equal(portrait.image, null);
  assert.equal(worker.stopped, true);
});

test("a blocked worker or unsupported browser never prevents camera play", t => {
  const { portrait, worker } = fixture(t);
  worker.onerror();
  assert.equal(portrait.status, "unavailable");
  globalThis.OffscreenCanvas = undefined;
  const unsupported = new Portrait("runtime");
  unsupported.capture(video);
  assert.equal(unsupported.status, "unavailable");
  assert.equal(unsupported.image, null);
  unsupported.close();
});

test("one slow frame can recover; three consecutive slow frames disable the effect", t => {
  const { portrait, worker, advance } = fixture(t);
  worker.reply({ ready: true });
  for (const delay of [190, 10, 110, 110, 110]) {
    advance(60);
    assert.equal(portrait.status, "ready");
    portrait.capture(video);
    advance(delay);
    worker.reply({ matte: {} });
    if (delay === 190) assert.equal(portrait.image, null);
  }
  assert.equal(portrait.status, "slow");
  assert.equal(worker.stopped, true);
  assert.equal(portrait.image, null);
});

test("busy inference backs off the cutout first; sustained hand pressure disables it", t => {
  const { portrait, worker, advance, messages } = fixture(t);
  worker.reply({ ready: true });
  for (let i = 0; i < 3; i++) {
    portrait.capture(video, null, 22);
    advance(60);
    worker.reply({ matte: {} });
  }
  assert.equal(portrait.status, "ready");
  portrait.capture(video);
  assert.equal(messages.length, 4); // startup and three samples, not a fourth at 60 ms
  for (let i = 0; i < 3; i++) {
    advance(100);
    portrait.capture(video, null, 38);
    worker.reply({ matte: {} });
  }
  assert.equal(portrait.status, "slow");
  assert.equal(worker.stopped, true);
});
