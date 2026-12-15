const SIZE = 256;
const MAX_EDGE = 768;
const MAX_AGE = 180; // ms from capture, not from delivery

// currentTime can advance every display refresh even on a 30 fps camera.
// Prefer a decoded frame counter; some engines report zero for live streams.
export class CameraFrames {
  take(video, timeMs) {
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false;
    const slot = Math.floor(timeMs * 30 / 1000);
    if (slot === this.slot) return false;
    const frames = video.getVideoPlaybackQuality?.().totalVideoFrames;
    if (frames > 0 ? frames === this.frames : video.currentTime === this.time) return false;
    this.frames = frames;
    this.time = video.currentTime;
    this.slot = slot;
    return true;
  }
}

function surface(size) {
  const ctx = new OffscreenCanvas(size, size).getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  return ctx;
}

// The portrait model can miss thin fingers. Reinforce the palm and individual
// fingers, not a bounding box that would also show the room between them.
function addHand(mask, hand, width, height) {
  if (hand?.length !== 21) return;
  const points = hand.map(p => [p.x * width, p.y * height]);
  const span = Math.hypot(points[5][0] - points[17][0], points[5][1] - points[17][1]);
  mask.lineWidth = Math.max(1, Math.min(span * .2, width * .06));
  mask.lineCap = mask.lineJoin = "round";
  mask.beginPath();
  mask.moveTo(...points[0]);
  for (const i of [1, 2, 5, 9, 13, 17]) mask.lineTo(...points[i]);
  mask.closePath();
  mask.fill();
  for (let base = 1; base <= 17; base += 4) {
    mask.moveTo(...points[base]);
    for (let i = 1; i <= 3; i++) mask.lineTo(...points[base + i]);
  }
  mask.stroke();
}

// One worker per camera session. Never queue frames: the blade and beat clock
// must keep up even when the visual effect can't.
export class Portrait {
  status = "loading";
  lastSent = -Infinity;
  shownAt = -Infinity;
  slow = 0;
  minGap = 50;
  busy = 0;

  constructor(vision) {
    try {
      if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function"
        || !OffscreenCanvas.prototype.transferToImageBitmap) {
        this.status = "unavailable";
        return;
      }
      this.input = surface(SIZE);
      this.mask = surface(SIZE);
      this.snapshot = surface(1);
      this.layer = surface(1);
      const worker = this.worker = new Worker(new URL("./portrait-worker.js", import.meta.url));
      worker.onerror = worker.onmessageerror = () => this.close("unavailable");
      worker.onmessage = ({ data }) => {
        if (!this.worker) return;
        try {
          if (data.ready) {
            clearTimeout(this.timer);
            this.status = "ready";
          } else if (data.failed) this.close("unavailable");
          else this.receive(data.matte);
        } catch { this.close("unavailable"); }
      };
      this.timer = setTimeout(() => this.close("unavailable"), 12000);
      worker.postMessage({ vision });
    } catch { this.close("unavailable"); }
  }

  capture(video, hand, trackingMs = 0) {
    const time = performance.now();
    if (this.status !== "ready" || this.pending || time - this.lastSent < this.minGap) return;
    try {
      const { videoWidth: w, videoHeight: h } = video;
      const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
      const width = Math.round(w * scale), height = Math.round(h * scale);
      const snap = this.snapshot.canvas;
      if (snap.width !== width || snap.height !== height) {
        snap.width = width;
        snap.height = height;
      }
      this.snapshot.drawImage(video, 0, 0, width, height);
      this.input.drawImage(snap, 0, 0, SIZE, SIZE);
      const frame = this.input.canvas.transferToImageBitmap();
      this.lastSent = time;
      this.pending = { time, hand, trackingMs };
      this.timer = setTimeout(() => this.close("slow"), 1000);
      this.worker.postMessage({ frame, time }, [frame]);
    } catch { this.close("unavailable"); }
  }

  receive(matte) {
    clearTimeout(this.timer);
    const pending = this.pending;
    this.pending = null;
    if (!pending || pending.discard) return;
    const age = performance.now() - pending.time;
    // Back off before switching off. Prefer a less frequent portrait over
    // competing with the hand tracker for a 33 ms camera-frame budget.
    this.busy = age > 40 || pending.trackingMs > 20 ? this.busy + 1 : 0;
    if (this.busy >= 3) this.minGap = 100;
    this.slow = age > 100 || pending.trackingMs > 33 ? this.slow + 1 : 0;
    if (this.slow >= 3) return this.close("slow");
    if (age > MAX_AGE) return;

    // Pair each matte with its own frame. Applying an old outline to live
    // video can reveal strips of the room when the player moves.
    const snap = this.snapshot.canvas;
    const { width, height } = snap;
    const layer = this.layer;
    if (layer.canvas.width !== width || layer.canvas.height !== height) {
      layer.canvas.width = width;
      layer.canvas.height = height;
    }
    this.mask.putImageData(matte, 0, 0);
    layer.clearRect(0, 0, width, height);
    layer.drawImage(this.mask.canvas, 0, 0, width, height);
    addHand(layer, pending.hand, width, height);
    layer.globalCompositeOperation = "source-in";
    layer.drawImage(snap, 0, 0);
    layer.globalCompositeOperation = "source-over";
    this.shownAt = pending.time;
  }

  get image() {
    return performance.now() - this.shownAt <= MAX_AGE ? this.layer.canvas : null;
  }

  reset() {
    // A reply from before a pause, resize or level change must not reappear.
    if (this.pending) this.pending.discard = true;
    this.shownAt = -Infinity;
    for (const ctx of [this.snapshot, this.mask, this.layer]) {
      if (ctx) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
  }

  close(status = "closed") {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.pending = null;
    this.status = status;
    this.reset();
  }
}
