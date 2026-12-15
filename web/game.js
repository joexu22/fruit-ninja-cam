// Browser port with local MediaPipe tracking and Canvas 2D rendering.
import { COMBO_WINDOW, SLOW, Throws, Practice, lessons, cut, swipeAngle, trackCameraTip } from "./play.mjs";
import { BeatClock, Music, campaignSet } from "./rhythm.mjs";
import { levels, LevelRun, Progress } from "./campaign.mjs";
import { CameraFrames, Portrait } from "./portrait.mjs";

const VISION_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// --- config (mirrors config.py) ---------------------------------------------
const CFG = {
  REF_HEIGHT: 720,
  TRAIL_MAX_POINTS: 16,
  TRAIL_MAX_AGE: 0.35,
  STARTING_LIVES: 3,
  GRAVITY: 1400,
  FRUIT_R_MIN: 36,
  FRUIT_R_MAX: 52,
  BOMB_R: 40,
  APEX_MIN: 0.04,
  APEX_MAX: 0.18,
  VX_SPREAD_FRAC: 0.22,
  MIN_SLICE_SPEED: 450,
  BLADE_WIDTH: 15,
};

const GOLD = "#ffdc46";
const MINT = "#68ffdb";
const DANGER = "#ff4448";
const BLADE_GLOW = "#28eacf";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// Colours converted from theme.py (BGR → RGB).
const STYLES = {
  Apple: { skin: "#d62e30", shadow: "#80181e", flesh: "#faeece", juice: "#ec605a", core: "#ecd6b2", rind: "#d83c3c", seeds: true, stem: true, leaf: true, gloss: 0.75 },
  Orange: { skin: "#fc8a18", shadow: "#b0540c", flesh: "#ffba60", juice: "#ff9e28", core: "#ffd896", rind: "#ffe8be", segments: 8, speckle: 0.5, stem: true, gloss: 0.45 },
  Banana: { skin: "#f4d648", shadow: "#ba8c1e", flesh: "#faeeba", juice: "#f6e278", rind: "#e8c846", shape: "crescent", gloss: 0.5 },
  Watermelon: { skin: "#3a943e", shadow: "#20521c", flesh: "#f4ecc4", juice: "#e84648", core: "#e04246", rind: "#76be60", stripes: "#286022", seeds: true, gloss: 0.6 },
  Grape: { skin: "#8a369c", shadow: "#541a60", flesh: "#d6e2b2", juice: "#963ea8", rind: "#8c4696", shape: "cluster", stem: true, gloss: 0.8 },
  Lemon: { skin: "#f6d834", shadow: "#b28c18", flesh: "#fcf096", juice: "#f8e25a", core: "#fef6c4", rind: "#fef8ce", shape: "ellipse", segments: 7, speckle: 0.4, gloss: 0.5 },
};
const FRUIT_NAMES = Object.keys(STYLES);
const CLUSTER = [[0, -0.52, 0.42], [-0.46, -0.16, 0.44], [0.46, -0.16, 0.44], [-0.24, 0.34, 0.46], [0.24, 0.34, 0.46], [0, -0.02, 0.46], [0, 0.72, 0.34]];

// --- dom / canvas -------------------------------------------------------------
const byId = (id) => document.getElementById(id);
const canvas = byId("stage");
const ctx = canvas.getContext("2d");
const video = byId("cam");
const menu = byId("menu");
const hud = byId("hud");
const results = byId("results");
const guide = byId("guide");
const pauseDialog = byId("break");
const statusEl = byId("status");
const btnCam = byId("play-cam");
const btnPointer = byId("play-pointer");
const score = byId("score");
const lives = byId("lives");
const pauseButton = byId("pause");
const scoreboard = hud.querySelector(".scoreboard");
const hint = byId("hint");
const combo = byId("combo");
const feedback = byId("feedback");
const tutorial = byId("tutorial");
const slow = byId("slow");
const coach = byId("coach");
const graduation = byId("graduation");
const tracking = byId("tracking");
const levelMap = byId("map");
const campaign = byId("campaign");
const endless = byId("endless");
const next = byId("next");
const replay = byId("replay");

let W = 0, H = 0, DPR = 1, K = 1; // K scales pixel sizes from the 720p reference
function resize() {
  const oldW = W, oldH = H, oldK = K;
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  K = Math.max(0.6, Math.min(1.5, Math.min(W, H) / CFG.REF_HEIGHT));
  for (const f of game.fruits) {
    f.x *= W / oldW; f.vx *= W / oldW;
    f.y *= H / oldH; f.vy *= H / oldH;
    f.r = Math.round(f.r * K / oldK);
  }
  game.practice?.layout(W, H, K);
  portrait?.reset();
  resetBlade();
  spriteCache.clear();
}
window.addEventListener("resize", resize);

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const now = () => performance.now() / 1000;

const bestKey = () => slow.checked ? "fnc-best-slow" : "fnc-best";
const bests = new Map();
const campaignKey = "fnc-campaign-v1";
let progress = new Progress();
try {
  progress = new Progress(localStorage.getItem(campaignKey));
  tutorial.checked = localStorage.getItem("fnc-tutorial") !== "off";
  slow.checked = localStorage.getItem("fnc-pace") === "slow";
  for (const key of ["fnc-best", "fnc-best-slow"]) bests.set(key, Number(localStorage.getItem(key)) || 0);
} catch { /* The game also works without storage. */ }
let selected = levels[progress.unlocked - 1]; // null selects Endless

function save(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

function currentBest() {
  return selected ? progress.best(selected.level, slow.checked) : bests.get(bestKey()) || 0;
}

function displayBest() {
  const best = currentBest().toLocaleString();
  for (const el of document.querySelectorAll("[data-best]")) el.textContent = best;
}

function selectLevel(stage) {
  selected = stage;
  campaign.ariaPressed = String(!!stage);
  endless.ariaPressed = String(!stage);
  byId("selection").textContent = stage ? `${stage.level}/${levels.length}` : "";
  byId("objective").textContent = stage ? `${stage.title} · Slice ${stage.goal}` : "Choose a level";
  displayBest();
}

function openMap() {
  if (btnCam.disabled) { stopCamera(); statusEl.textContent = ""; }
  const tiles = byId("tiles");
  tiles.replaceChildren();
  byId("clears").textContent = `${progress.cleared} / ${levels.length} cleared · Choose a level`;
  for (const stage of levels) {
    const { level, title, goal } = stage;
    const tile = document.createElement("button");
    const done = level <= progress.cleared;
    tile.disabled = level > progress.unlocked;
    tile.classList.toggle("done", done);
    tile.textContent = level;
    if (done || tile.disabled) {
      tile.insertAdjacentHTML("beforeend", `<svg aria-hidden="true"><use href="#${done ? "cup" : "lock"}"/></svg>`);
    }
    if (stage === selected) tile.setAttribute("aria-current", "true");
    const label = `${level}. ${title} · Slice ${goal}`;
    const best = progress.best(level, slow.checked);
    tile.setAttribute("aria-label", `${label}, ${done ? "cleared" : tile.disabled ? "locked" : "unlocked"}, best ${best}`);
    const preview = () => { byId("preview").textContent = `${label} · ${tile.disabled ? "Locked" : `Best ${best}`}`; };
    tile.onfocus = tile.onpointerenter = preview;
    tile.onclick = () => {
      selectLevel(stage);
      levelMap.close();
      btnCam.focus();
    };
    tiles.append(tile);
  }
  levelMap.showModal();
  tiles.children[(selected?.level ?? progress.unlocked) - 1].focus();
}

// All audio is optional. Only gesture handlers may create or resume the context.
const sound = byId("sound");
const mixer = byId("mixer");
const masterOn = byId("master-on");
const musicOn = byId("music-on");
const volume = byId("volume");
const trackLabel = byId("track");
let audio;
let music;
try {
  masterOn.checked = localStorage.getItem("fnc-sound") !== "off";
  musicOn.checked = localStorage.getItem("fnc-music") !== "off";
  volume.value = localStorage.getItem("fnc-volume") ?? volume.value;
} catch { /* defaults */ }

function mix() {
  const muted = !masterOn.checked || !musicOn.checked || volume.valueAsNumber === 0;
  sound.ariaPressed = String(masterOn.checked);
  sound.querySelector("use").setAttribute("href", masterOn.checked ? "#speaker" : "#muted");
  document.querySelector("header [data-mixer]").classList.toggle("silent", muted);
  byId("percent").textContent = `${volume.value}%`;
  volume.setAttribute("aria-valuetext", `${volume.value}%`);
  music?.mix(volume.valueAsNumber / 100, muted);
  const track = game.clock?.track ?? (selected && !game.practice ? campaignSet(selected.level).track : null);
  byId("music-info").textContent = track
    ? `${selected ? `Level ${selected.level} · ` : ""}${track.title} · ${track.bpm} BPM`
    : game.practice ? "Tutorial · Effects only" : "Endless · Dojo Chop & Blade Rhythm";
  byId("music-status").textContent = !masterOn.checked ? "All sound is off."
    : muted ? "Music muted. Beat timing stays the same."
    : track && music?.buffers.get(track) === false ? "Track unavailable. Playing silently."
    : "Press M to toggle music. The tutorial uses sound effects only.";
}

function enableAudio() {
  if (!window.AudioContext || !masterOn.checked) return;
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") audio.resume().catch(() => {});
    if (!music) {
      music = new Music(audio);
      mix();
    }
  } catch { /* Browser blocked audio. The beat clock still runs. */ }
}

function chirp(from, to, length, delay = 0) {
  if (audio?.state !== "running" || !masterOn.checked) return;
  const start = audio.currentTime + delay;
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  tone.type = "triangle";
  tone.frequency.setValueAtTime(from, start);
  tone.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(.001, start);
  gain.gain.exponentialRampToValueAtTime(.16, start + .01);
  gain.gain.exponentialRampToValueAtTime(.001, start + length);
  tone.connect(gain).connect(audio.destination);
  tone.start(start);
  tone.stop(start + length);
}

// --- sprites -----------------------------------------------------------------
const spriteCache = new Map();

function makeCanvas(size) {
  const c = document.createElement("canvas");
  c.width = c.height = Math.ceil(size * DPR);
  const g = c.getContext("2d");
  g.scale(DPR, DPR);
  return [c, g];
}

function silhouette(g, st, c, r) {
  g.beginPath();
  if (st.shape === "cluster") {
    for (const [dx, dy, br] of CLUSTER) { g.moveTo(c + dx * r + br * r, c + dy * r); g.arc(c + dx * r, c + dy * r, br * r, 0, Math.PI * 2); }
  } else if (st.shape === "ellipse") {
    const a = (-18 * Math.PI) / 180;
    g.ellipse(c, c, r, r * 0.78, a, 0, Math.PI * 2);
    for (const s of [-1, 1]) {
      const px = c + s * r * 0.95 * Math.cos(a), py = c + s * r * 0.95 * Math.sin(a);
      g.moveTo(px + r * 0.16, py); g.arc(px, py, r * 0.16, 0, Math.PI * 2);
    }
  } else if (st.shape !== "crescent") {
    g.arc(c, c, r, 0, Math.PI * 2);
  }
}

function fillSilhouette(g, st, c, r, color) {
  g.fillStyle = color;
  g.strokeStyle = color;
  if (st.shape === "crescent") {
    g.lineWidth = r * 0.52; g.lineCap = "round";
    g.beginPath(); g.ellipse(c, c - r * 0.3, r * 0.98, r * 0.92, 0, (28 * Math.PI) / 180, (152 * Math.PI) / 180); g.stroke();
  } else {
    silhouette(g, st, c, r); g.fill();
  }
}

// Shading on top of the silhouette: key light upper-left, core shadow lower-right, spec + rim.
function shade(g, c, r, cx, cy, rr, gloss, dark = 0.55) {
  const lx = cx - rr * 0.38, ly = cy - rr * 0.42;
  let grad = g.createRadialGradient(lx, ly, rr * 0.05, cx, cy, rr * 1.15);
  grad.addColorStop(0, "rgba(255,255,255,0.28)");
  grad.addColorStop(0.45, "rgba(255,255,255,0)");
  grad.addColorStop(0.8, `rgba(0,0,0,${dark * 0.6})`);
  grad.addColorStop(1, `rgba(0,0,0,${dark})`);
  g.fillStyle = grad; g.fillRect(0, 0, c * 2, c * 2);
  grad = g.createRadialGradient(lx, ly, 0, lx, ly, rr * 0.34);
  grad.addColorStop(0, `rgba(255,255,255,${0.85 * gloss})`);
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, c * 2, c * 2);
  grad = g.createRadialGradient(cx, cy, rr * 0.82, cx, cy, rr * 1.05);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(1, "rgba(200,220,255,0.18)");
  g.fillStyle = grad; g.fillRect(0, 0, c * 2, c * 2);
}

function drawStem(g, c, r, leaf) {
  const top = c - r * 0.92;
  g.strokeStyle = "#523418"; g.lineWidth = Math.max(2, r * 0.11); g.lineCap = "round";
  g.beginPath(); g.moveTo(c + r * 0.02, top + r * 0.16); g.lineTo(c - r * 0.1, top - r * 0.34); g.stroke();
  if (leaf) {
    g.save(); g.translate(c + r * 0.3, top - r * 0.24); g.rotate((-28 * Math.PI) / 180);
    g.fillStyle = "#4a9c2e"; g.beginPath(); g.ellipse(0, 0, r * 0.34, r * 0.16, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#347420"; g.lineWidth = Math.max(1, r * 0.05); g.stroke(); g.restore();
  }
}

function fruitSprite(name, r) {
  const key = `f:${name}:${r}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const st = STYLES[name];
  const size = r * 2 * 1.42, c = size / 2;
  const [cv, g] = makeCanvas(size);
  fillSilhouette(g, st, c, r, st.skin);
  g.globalCompositeOperation = "source-atop";
  if (st.stripes) {
    g.fillStyle = st.stripes;
    for (let i = -2; i <= 2; i++) {
      const off = i * r * 0.46;
      g.beginPath(); g.ellipse(c + off, c, Math.max(2, r * 0.13), r * 1.05, (off / r) * 0.16, 0, Math.PI * 2); g.fill();
    }
  }
  if (st.speckle) {
    for (let i = 0; i < r * 6; i++) {
      g.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${0.12 * st.speckle})` : `rgba(255,255,255,${0.12 * st.speckle})`;
      g.fillRect(c + rand(-r, r), c + rand(-r, r), 1.2, 1.2);
    }
  }
  if (st.shape === "cluster") {
    for (const [i, [dx, dy, br]] of CLUSTER.entries()) {
      g.save();
      g.beginPath(); g.arc(c + dx * r, c + dy * r, br * r, 0, Math.PI * 2); g.clip();
      g.fillStyle = st.skin; g.fill();
      g.fillStyle = i % 2 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)"; g.fill();
      shade(g, c, r, c + dx * r, c + dy * r, br * r, st.gloss, 0.45);
      g.restore();
      g.beginPath(); g.arc(c + dx * r, c + dy * r, br * r, 0, Math.PI * 2);
      g.strokeStyle = "rgba(30,0,40,0.4)"; g.lineWidth = Math.max(1, r * 0.04); g.stroke();
    }
  } else if (st.shape === "crescent") {
    shade(g, c, r, c, c - r * 0.1, r * 1.05, st.gloss, 0.5);
    g.fillStyle = "rgba(60,40,10,0.55)";
    for (const ang of [28, 152]) {
      const a = (ang * Math.PI) / 180;
      g.beginPath(); g.arc(c + r * 0.98 * Math.cos(a), c - r * 0.3 + r * 0.92 * Math.sin(a), r * 0.24, 0, Math.PI * 2); g.fill();
    }
  } else {
    shade(g, c, r, c, c, r, st.gloss, .4);
    g.fillStyle = "#fffbd9c9";
    g.beginPath(); g.ellipse(c - r * .48, c - r * .52, r * .25, r * .1, -.65, 0, 2 * Math.PI); g.fill();
    g.beginPath(); g.arc(c - r * .7, c - r * .28, r * .063, 0, 2 * Math.PI); g.fill();
  }
  g.globalCompositeOperation = "source-over";
  if (st.stem) drawStem(g, c, r, st.leaf);
  const sprite = { canvas: cv, size };
  spriteCache.set(key, sprite);
  return sprite;
}

function bombSprite(r) {
  const key = `b:${r}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const size = r * 2 * 1.42, c = size / 2;
  const [cv, g] = makeCanvas(size);
  g.fillStyle = "#16172e"; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = "source-atop";
  shade(g, c, r, c, c, r, 1.0, 0.6);
  g.globalCompositeOperation = "source-over";
  g.strokeStyle = "#b9c8e3"; g.lineWidth = r * .06;
  g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = DANGER; g.lineCap = "round"; g.lineWidth = r * .24;
  for (const sign of [-1, 1]) {
    g.beginPath();
    g.moveTo(c - sign * r * .32, c - r * .25);
    g.lineTo(c + sign * r * .32, c + r * .39);
    g.stroke();
  }
  g.fillStyle = "#5c5254"; g.beginPath(); g.ellipse(c - r * 0.1, c - r * 0.86, r * 0.26, r * 0.16, (-18 * Math.PI) / 180, 0, Math.PI * 2); g.fill();
  const sprite = { canvas: cv, size };
  spriteCache.set(key, sprite);
  return sprite;
}

function cutFace(name, r) {
  const key = `c:${name}:${r}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const st = STYLES[name];
  const size = r * 2.1, c = size / 2;
  const [cv, g] = makeCanvas(size);
  const disc = (rad, col) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, rad, 0, Math.PI * 2); g.fill(); };
  disc(r, st.rind || st.shadow);
  disc(r * 0.9, st.flesh);
  if (st.core) disc(r * 0.74, st.core);
  if (st.segments) {
    g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = Math.max(1, r * 0.045);
    for (let i = 0; i < st.segments; i++) {
      const a = (2 * Math.PI * i) / st.segments;
      g.beginPath(); g.moveTo(c, c); g.lineTo(c + r * 0.86 * Math.cos(a), c + r * 0.86 * Math.sin(a)); g.stroke();
    }
    g.fillStyle = "rgba(255,255,255,0.6)"; g.beginPath(); g.arc(c, c, r * 0.1, 0, Math.PI * 2); g.fill();
  }
  if (st.seeds) {
    g.fillStyle = "#221a1c";
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4, d = (0.3 + (i % 3) * 0.14) * r;
      g.beginPath(); g.ellipse(c + d * Math.cos(a), c + d * Math.sin(a), Math.max(1, r * 0.055), Math.max(2, r * 0.085), a, 0, Math.PI * 2); g.fill();
    }
  }
  const grad = g.createRadialGradient(c - r * 0.24, c - r * 0.3, 0, c - r * 0.24, c - r * 0.3, r * 0.6);
  grad.addColorStop(0, "rgba(255,255,255,0.22)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  const sprite = { canvas: cv, size };
  spriteCache.set(key, sprite);
  return sprite;
}

function blit(sprite, x, y, rot = 0, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(sprite.canvas, -sprite.size / 2, -sprite.size / 2, sprite.size, sprite.size);
  ctx.restore();
}

// --- game logic (port of game.py) --------------------------------------------
const State = { MENU: "menu", PLAYING: "playing", GAME_OVER: "over", CLEAR: "clear" };

const game = {
  state: State.MENU,
  score: 0,
  lives: CFG.STARTING_LIVES,
  fruits: [],
  time: 0,
  pace: 1,
  practice: null,
  throws: new Throws(),
  clock: null,
  lastSliceAt: 0,
  combo: 0,
  sliced: 0,
  topCombo: 0,
  events: [],

  start(practice) {
    this.state = State.PLAYING;
    this.time = 0;
    this.pace = slow.checked ? SLOW : 1;
    this.practice = practice ? new Practice() : null;
    this.practice?.layout(W, H, K);
    this.run = !practice && selected ? new LevelRun(selected, this.pace) : null;
    this.throws = this.run ? null : new Throws();
    this.dodged = 0;
    this.score = 0;
    this.lives = CFG.STARTING_LIVES;
    this.fruits = [];
    this.clock = practice ? null : this.run?.clock ?? new BeatClock(this.throws.stage, this.pace);
    this.levelUp = this.launched = false;
    this.lastSliceAt = 0;
    this.combo = 0;
    this.sliced = this.topCombo = 0;
    this.events = [];
  },

  gravity() { return CFG.GRAVITY * (H / CFG.REF_HEIGHT); },

  update(dt, trail) {
    // Music keeps its native pitch on Slow. Only the density of launch beats changes.
    this.launched = false;
    if (this.run) {
      const wave = this.run.tick(dt, this.fruits, this.sliced);
      this.launched = !!wave.length;
      if (wave.some(item => item.bomb)) trail.length = 0;
      for (const { x, vx, bomb } of wave) {
        // Matched vertical paths make pairs sliceable in a single sweep.
        const f = this.makeProjectile(bomb);
        f.x = x * W;
        f.vx = vx * W;
        f.vy = -Math.sqrt(2 * this.gravity() * (f.y - H * .21));
        this.fruits.push(f);
      }
    } else if (this.clock.tick(dt) && this.fruits.length <= 3) {
      this.launched = true;
      const kind = this.throws.next();
      this.launch(kind);
      if (kind === "bomb") this.clock.hold(1 / this.pace);
    }
    dt *= this.pace;
    this.time += dt;
    const t = this.time;
    this.levelUp = false;
    const g = this.gravity();
    for (const f of this.fruits) { f.vy += g * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.vrot * dt; }
    this.resolveSlices(trail, t);
    if (this.state !== State.PLAYING) return;
    if (this.run && this.sliced >= this.run.stage.goal) {
      this.state = State.CLEAR;
      return;
    }
    this.cullMissed();
    if (!this.run && this.events.length && this.state === State.PLAYING) {
      this.levelUp = this.throws.advance(this.sliced);
      if (this.levelUp) this.clock.advance(this.throws.stage);
    }
    if (t - this.lastSliceAt > COMBO_WINDOW) this.combo = 0;
  },

  launch(kind) {
    const f = this.makeProjectile(kind === "bomb");
    if (kind === "pair") {
      // Parallel arcs give the player a predictable horizontal swipe.
      const gap = Math.min(W * .17, 95 * K);
      const center = rand(W * .4, W * .6);
      f.x = center - gap;
      f.vx = (W / 2 - center) * .55;
      this.fruits.push({ ...f, x: center + gap, name: f.name === "Apple" ? "Orange" : "Apple" });
    }
    this.fruits.push(f);
  },

  makeProjectile(isBomb) {
    const x = rand(W * 0.15, W * 0.85);
    const y = H + 40 * K;
    const spread = W * CFG.VX_SPREAD_FRAC;
    let vx = rand(-spread, spread);
    if (x < W * 0.35) vx = Math.abs(vx);
    else if (x > W * 0.65) vx = -Math.abs(vx);
    const apexY = H * rand(CFG.APEX_MIN, CFG.APEX_MAX);
    const vy = -Math.sqrt(2 * this.gravity() * Math.max(80, y - apexY));
    const base = { x, y, vx, vy, rot: 0, vrot: rand(-1.6, 1.6) };
    if (isBomb) return { ...base, r: Math.round(CFG.BOMB_R * K), name: "BOMB", isBomb: true, vrot: rand(-0.6, 0.6) };
    const name = FRUIT_NAMES[Math.floor(Math.random() * FRUIT_NAMES.length)];
    return { ...base, r: Math.round(rand(CFG.FRUIT_R_MIN, CFG.FRUIT_R_MAX) * K), name, isBomb: false };
  },

  resolveSlices(trail, t) {
    if (trail.length < 2) return;
    for (const f of this.fruits) {
      if (f.dead) continue;
      const angle = swipeAngle(trail, f, CFG.MIN_SLICE_SPEED * K * this.pace);
      if (angle === null) continue;
      f.dead = true;
      if (f.isBomb) {
        this.state = State.GAME_OVER;
        this.events.push({ ...f, bomb: true });
        this.fruits = this.fruits.filter((q) => !q.dead);
        return;
      }
      this.combo = t - this.lastSliceAt <= COMBO_WINDOW ? this.combo + 1 : 1;
      this.lastSliceAt = t;
      const hit = cut(f, angle, this.combo);
      this.score += hit.points;
      this.sliced++;
      this.topCombo = Math.max(this.topCombo, this.combo);
      this.events.push(hit);
    }
    this.fruits = this.fruits.filter((q) => !q.dead);
  },

  cullMissed() {
    const kept = [];
    for (const f of this.fruits) {
      if (f.y - f.r > H + 10 * K) {
        if (f.isBomb) this.dodged++;
        else {
          this.lives -= 1;
          this.events.push({ ...f, missed: true });
          if (this.lives === 0) { this.state = State.GAME_OVER; break; }
        }
        continue;
      }
      kept.push(f);
    }
    this.fruits = kept;
  },
};

// --- input: blade trail from hand tracking or pointer ------------------------
const trail = [];
let tip = null;
let tipSeenAt = 0;

function resetBlade() {
  tip = null;
  trail.length = 0;
}

function pushTip(x, y, t) {
  tip = { x, y };
  tipSeenAt = t;
  trail.push({ x, y, t });
  while (trail.length > CFG.TRAIL_MAX_POINTS) trail.shift();
}

function ageTrail(t) {
  while (trail.length && t - trail[0].t > CFG.TRAIL_MAX_AGE) trail.shift();
  if (t - tipSeenAt > 0.25) {
    tip = null;
    if (mode === "cam") trail.length = 0;
  }
}

canvas.addEventListener("pointermove", (e) => {
  if (mode !== "pointer" || game.state !== State.PLAYING || !e.isPrimary) return;
  if (e.pointerType === "mouse" || e.buttons || e.pointerType === "touch") {
    const events = e.getCoalescedEvents?.();
    for (const ev of events?.length ? events : [e]) pushTip(ev.clientX, ev.clientY, ev.timeStamp / 1000);
  }
});
canvas.addEventListener("pointerdown", (e) => {
  if (mode !== "pointer" || game.state !== State.PLAYING || !e.isPrimary) return;
  resetBlade();
  pushTip(e.clientX, e.clientY, e.timeStamp / 1000);
});
canvas.addEventListener("pointercancel", resetBlade);

// --- hand tracking -----------------------------------------------------------
let landmarker = null;
let portrait = null;
let modelLoading = null;
let cameraRequest = 0;
let mode = null; // "cam" | "pointer"
let cameraFrames = null;
let hasTracked = false;

async function loadTracker() {
  const { FilesetResolver, HandLandmarker } = await import(`${VISION_URL}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${VISION_URL}/wasm`);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    return await HandLandmarker.createFromOptions(fileset, opts("GPU"));
  } catch {
    return HandLandmarker.createFromOptions(fileset, opts("CPU"));
  }
}

function stopCamera() {
  cameraRequest++;
  portrait?.close();
  portrait = null;
  ctx.clearRect(0, 0, W, H);
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  cameraFrames = null;
  btnCam.disabled = false;
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    statusEl.textContent = "Camera unavailable. Use HTTPS or localhost, or choose mouse / touch.";
    return;
  }
  const request = ++cameraRequest;
  btnCam.disabled = true;
  statusEl.textContent = "Loading hand tracking…";
  try {
    if (!landmarker) {
      modelLoading ??= loadTracker().finally(() => { modelLoading = null; });
      landmarker = await modelLoading;
    }
    if (request !== cameraRequest) return;
    statusEl.textContent = "Allow camera access to start, or choose mouse / touch.";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    // Mouse/touch remains available even while a permission prompt is pending.
    if (request !== cameraRequest) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    stream.getVideoTracks()[0].onended = () => {
      if (request === cameraRequest) showMenu("Camera disconnected. Try again or choose mouse / touch.");
    };
    video.srcObject = stream;
    await video.play();
    if (request !== cameraRequest) return;
    mode = "cam";
    cameraFrames = new CameraFrames();
    portrait = new Portrait(VISION_URL);
    begin(tutorial.checked);
  } catch (err) {
    if (request !== cameraRequest) return;
    stopCamera();
    statusEl.textContent = err.name === "NotAllowedError"
      ? "Camera access denied. Allow access and retry, or choose mouse / touch."
      : "Couldn’t start hand tracking. Retry or choose mouse / touch.";
    btnPointer.focus();
  }
}

function videoRect() {
  const vw = video.videoWidth, vh = video.videoHeight;
  const s = Math.max(W / vw, H / vh);
  const dw = vw * s, dh = vh * s;
  return { dw, dh, ox: (W - dw) / 2, oy: (H - dh) / 2, width: W, height: H };
}

function trackHand(t) {
  if (!landmarker || !cameraFrames?.take(video, t * 1000)) return;
  // The cutout is cosmetic. Track the original frame even when the forest
  // effect is warming up, behind, or unavailable.
  const started = performance.now();
  const res = landmarker.detectForVideo(video, started);
  const hand = res.landmarks && res.landmarks[0];
  portrait?.capture(video, hand, performance.now() - started);
  tip = trackCameraTip(trail, hand, t, videoRect(), CFG.TRAIL_MAX_POINTS);
  if (!tip) return;
  tipSeenAt = t;
  hasTracked = true;
}

// --- effects -----------------------------------------------------------------
const fx = { halves: [], particles: [], cuts: [], texts: [], shake: 0, flash: 0, lifeLost: 0, overAt: 0 };

function missFx(e) {
  fx.lifeLost = 1;
  fx.texts.push({ x: e.x, y: H - 52, text: "MISS  −1 ♥", color: "#ff7581", life: 1, small: true });
  chirp(340, 105, .28);
  feedback.textContent = `Miss! ${game.lives} ${game.lives === 1 ? "life" : "lives"} left.`;
}

function spawnSliceFx(e) {
  const st = STYLES[e.name];
  const chained = e.combo >= 2;
  fx.texts.push({
    x: e.x, y: e.y - e.r, text: `+${e.points}`, color: chained ? MINT : GOLD, life: .9,
    label: chained ? `${e.combo}× COMBO!` : "",
  });
  // Let a sweep through several fruit play a little rising riff:
  // players can hear the combo grow without looking away from the next toss.
  const pitch = 360 * Math.pow(1.17, Math.min(e.combo, 8));
  chirp(pitch, pitch * 2.1, .16);
  if (!game.practice) feedback.textContent = `${e.name}, plus ${e.points}. ${chained ? e.combo + " hit combo. " : ""}Score ${game.score}.`;
  fx.cuts.push({ x: e.x, y: e.y, r: e.r, angle: e.angle, life: .18, color: chained ? MINT : st.juice });
  if (reducedMotion.matches) return;
  const nx = -Math.sin(e.angle), ny = Math.cos(e.angle);
  const push = 150 * K;
  for (const side of [-1, 1]) {
    fx.halves.push({
      name: e.name, r: e.r, side, angle: e.angle,
      x: e.x, y: e.y, vx: e.vx * 0.5 + nx * push * side, vy: e.vy * 0.4 + ny * push * side - 60 * K,
      rot: 0, vrot: side * rand(2, 4), life: 1.6,
    });
  }
  for (let i = 0; i < (chained ? 28 : 18); i++) {
    const a = rand(0, Math.PI * 2), sp = rand(80, 420) * K;
    fx.particles.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp + e.vx * 0.3, vy: Math.sin(a) * sp - 120 * K, r: rand(2, 6) * K, color: st.juice, life: rand(0.4, 0.9), max: 0.9, g: 1 });
  }
  for (let i = 0; i < 10; i++) {
    const a = e.angle + rand(-0.5, 0.5) + (i % 2 ? Math.PI : 0), sp = rand(300, 700) * K;
    fx.particles.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rand(1.5, 3) * K, color: "#fff6d8", life: rand(0.15, 0.35), max: 0.35, g: 0.2, add: true });
  }
  fx.shake = Math.max(fx.shake, 0.18);
}

function spawnBombFx(e) {
  if (game.practice) {
    chirp(260, 125, .19);
    fx.texts.push({ x: e.x, y: e.y - e.r, text: "Careful!", color: "#ff8580", life: .75, small: true });
    return;
  }
  chirp(190, 38, .5);
  fx.texts.push({ x: e.x, y: e.y, text: "BOOM!", color: "#ff7950", life: .8 });
  if (reducedMotion.matches) return;
  fx.flash = 1;
  fx.shake = 0.7;
  for (let i = 0; i < 70; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(60, 620) * K;
    const hot = i < 45;
    fx.particles.push({
      x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (hot ? 0 : 80 * K),
      r: (hot ? rand(4, 12) : rand(14, 30)) * K, grow: hot ? 0 : 60 * K,
      color: hot ? ["#fff2b0", "#ffb640", "#ff6a1c"][i % 3] : "rgba(70,66,72,1)",
      life: hot ? rand(0.3, 0.8) : rand(0.8, 1.5), max: hot ? 0.8 : 1.5, g: hot ? 0.15 : -0.1, add: hot,
    });
  }
}

function updateFx(dt) {
  const g = game.gravity();
  for (const hit of fx.cuts) hit.life -= dt;
  fx.cuts = fx.cuts.filter(hit => hit.life > 0);
  for (const h of fx.halves) { h.vy += g * dt; h.x += h.vx * dt; h.y += h.vy * dt; h.rot += h.vrot * dt; h.life -= dt; }
  fx.halves = fx.halves.filter((h) => h.life > 0 && h.y - h.r < H + 60);
  for (const p of fx.particles) {
    p.vy += g * p.g * dt; p.vx *= 1 - 1.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.grow) p.r += p.grow * dt;
  }
  fx.particles = fx.particles.filter((p) => p.life > 0);
  for (const t of fx.texts) {
    if (!reducedMotion.matches) t.y -= 55 * K * dt;
    t.life -= dt;
  }
  fx.texts = fx.texts.filter((t) => t.life > 0);
  fx.shake = Math.max(0, fx.shake - dt * 1.6);
  fx.flash = Math.max(0, fx.flash - dt * 2.5);
  fx.lifeLost = Math.max(0, fx.lifeLost - dt * 2);
}

// --- drawing -----------------------------------------------------------------
function drawBackdrop() {
  ctx.clearRect(0, 0, W, H);
  // Transparent pixels reveal grove.svg. Never flash an unmasked camera frame.
  ctx.fillStyle = "rgba(3,16,36,.36)";
  ctx.fillRect(0, 0, W, H);
  const person = portrait?.image;
  if (person && video.readyState >= 2) {
    const { dw, dh, ox, oy } = videoRect();
    ctx.save();
    ctx.globalAlpha = .76;
    ctx.translate(W, 0); ctx.scale(-1, 1);
    ctx.drawImage(person, ox, oy, dw, dh);
    ctx.restore();
  }
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

function drawShadow(x, y, r) {
  const grad = ctx.createRadialGradient(x + r * 0.18, y + r * 0.3, 0, x + r * 0.18, y + r * 0.3, r * 1.2);
  grad.addColorStop(0, "rgba(0,0,0,0.35)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad; ctx.fillRect(x - r * 1.4, y - r * 1.2, r * 3, r * 3);
}

function drawPractice(p) {
  const { ring, fruits } = p;
  ctx.save();
  ctx.lineWidth = 4;
  ctx.strokeStyle = MINT;
  if (ring) {
    ctx.fillStyle = "#08253eaa";
    ctx.beginPath(); ctx.arc(ring.x, ring.y, ring.r, 0, 2 * Math.PI);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = MINT;
    ctx.beginPath(); ctx.arc(ring.x, ring.y, 6, 0, 2 * Math.PI); ctx.fill();
  } else if (fruits.length) {
    const target = fruits.at(-1);
    const vertical = p.step === 2;
    const x = vertical ? target.x : W / 2;
    const length = vertical ? target.r * 1.7 : Math.min(W * .4, target.r * 4);
    ctx.translate(x, target.y);
    if (vertical) ctx.rotate(Math.PI / 2);
    ctx.setLineDash([8, 8]);
    ctx.beginPath(); ctx.moveTo(-length, 0); ctx.lineTo(length, 0); ctx.stroke();
    ctx.setLineDash([]);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo((length - 9) * side, -9); ctx.lineTo(length * side, 0);
      ctx.lineTo((length - 9) * side, 9); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawFruits(t) {
  if (game.practice) drawPractice(game.practice);
  for (const f of game.practice?.fruits ?? game.fruits) {
    drawShadow(f.x, f.y, f.r);
    if (f.isBomb) {
      ctx.save();
      const glow = ctx.createRadialGradient(f.x, f.y, f.r * 0.8, f.x, f.y, f.r * 1.6);
      glow.addColorStop(0, "rgba(255,60,60,0.25)"); glow.addColorStop(1, "rgba(255,60,60,0)");
      ctx.fillStyle = glow; ctx.fillRect(f.x - f.r * 2, f.y - f.r * 2, f.r * 4, f.r * 4);
      ctx.restore();
      blit(bombSprite(f.r), f.x, f.y, f.rot);
      const a = f.rot - Math.PI / 2 - 0.3;
      const sx = f.x + Math.cos(a) * f.r * 1.15, sy = f.y + Math.sin(a) * f.r * 1.15;
      const flick = reducedMotion.matches ? 1 : 0.8 + 0.2 * Math.sin(t * 12);
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 14 * K);
      sg.addColorStop(0, `rgba(255,250,210,${flick})`); sg.addColorStop(0.4, "rgba(255,170,60,0.6)"); sg.addColorStop(1, "rgba(255,120,40,0)");
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, 14 * K, 0, Math.PI * 2); ctx.fill();
    } else {
      blit(fruitSprite(f.name, f.r), f.x, f.y, f.rot);
    }
  }
}

function drawHalves() {
  for (const h of fx.halves) {
    const alpha = clamp(h.life / 0.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(h.x, h.y);
    ctx.rotate(h.angle + h.rot);
    ctx.beginPath();
    ctx.rect(-h.r * 1.5, h.side < 0 ? -h.r * 1.5 : 0, h.r * 3, h.r * 1.5);
    ctx.clip();
    const s = fruitSprite(h.name, h.r);
    ctx.save(); ctx.rotate(-h.angle); ctx.drawImage(s.canvas, -s.size / 2, -s.size / 2, s.size, s.size); ctx.restore();
    const face = cutFace(h.name, h.r);
    ctx.save(); ctx.scale(1, 0.34); ctx.drawImage(face.canvas, -face.size / 2, -face.size / 2, face.size, face.size); ctx.restore();
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of fx.particles) {
    ctx.save();
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1) * (p.add ? 1 : 0.9);
    if (p.add) ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

// A short, tapered glint follows the actual cut angle, even on a low-frame-rate camera.
function drawCuts() {
  for (const hit of fx.cuts) {
    ctx.save();
    ctx.translate(hit.x, hit.y);
    ctx.rotate(hit.angle);
    const fade = hit.life / .18;
    ctx.globalAlpha = fade;
    ctx.scale(hit.r * (reducedMotion.matches ? 1 : 1.6 - fade * .6), hit.r);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = hit.color;
    ctx.lineWidth = .04;
    ctx.beginPath(); ctx.moveTo(-1.6, 0); ctx.lineTo(0, -.11);
    ctx.lineTo(1.6, 0); ctx.lineTo(0, .11); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  }
}

function smooth(pts) {
  let out = pts;
  for (let pass = 0; pass < 2; pass++) {
    if (out.length < 3) return out;
    const next = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i], b = out[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

// Tapered polygon along the trail: zero width at the tail, full width at the tip.
function ribbon(pts, width) {
  const n = pts.length, left = [], right = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const w = (width / 2) * (i / (n - 1));
    left.push([pts[i].x - dy * w, pts[i].y + dx * w]);
    right.push([pts[i].x + dy * w, pts[i].y - dx * w]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (const [x, y] of left) ctx.lineTo(x, y);
  const tip = pts[n - 1];
  ctx.arc(tip.x, tip.y, width / 2, Math.atan2(left[n - 1][1] - tip.y, left[n - 1][0] - tip.x), Math.atan2(right[n - 1][1] - tip.y, right[n - 1][0] - tip.x), true);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
}

function drawBlade(t) {
  if (reducedMotion.matches) t = 0;
  const pts = smooth(trail.map((p) => ({ x: p.x, y: p.y })));
  if (pts.length >= 2) {
    ctx.save();
    ctx.fillStyle = "rgba(50,245,225,0.48)";
    ctx.shadowColor = BLADE_GLOW; ctx.shadowBlur = 18 * K;
    ribbon(pts, CFG.BLADE_WIDTH * K * 1.6); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ribbon(pts, CFG.BLADE_WIDTH * K * 0.55); ctx.fill();
    ctx.restore();
  }
  if (!tip) return;
  const { x, y } = tip;
  ctx.save();
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 26 * K);
  glow.addColorStop(0, "rgba(120,180,255,0.7)"); glow.addColorStop(1, "rgba(120,180,255,0)");
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, 26 * K, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 6 * K, 0, Math.PI * 2); ctx.fill();
  const ring = (15 + 2 * Math.sin(t * 6)) * K;
  ctx.beginPath(); ctx.arc(x, y, ring, 0, Math.PI * 2);
  if (mode === "cam") {
    // Keep the marker distinct even against a bright sleeve or cutout.
    ctx.strokeStyle = "#07142c"; ctx.lineWidth = 5; ctx.stroke();
  }
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = t * 2.4 + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (ring + 4 * K), y + Math.sin(a) * (ring + 4 * K));
    ctx.lineTo(x + Math.cos(a) * (ring + 11 * K), y + Math.sin(a) * (ring + 11 * K));
    ctx.stroke();
  }
  ctx.restore();
}

function drawTexts() {
  if (fx.lifeLost > 0 && !reducedMotion.matches) {
    const edge = ctx.createLinearGradient(0, H - H * .18, 0, H);
    edge.addColorStop(0, "transparent");
    edge.addColorStop(1, `rgba(255,46,76,${fx.lifeLost * .58})`);
    ctx.fillStyle = edge;
    ctx.fillRect(0, H * .82, W, H * .18);
  }
  const s = clamp(K, .8, 1.25);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const tx of fx.texts) {
    ctx.save();
    const x = clamp(tx.x, 85 * s, W - 85 * s);
    const underHud = x < 200 || x > W - 200;
    ctx.translate(x, clamp(tx.y, underHud ? 142 : 40, H - 32));
    ctx.scale(s, s);
    ctx.globalAlpha = clamp(tx.life / .3, 0, 1);
    ctx.lineWidth = 7; ctx.strokeStyle = "#07142c"; ctx.lineJoin = "round";
    ctx.font = `900 ${tx.small ? 23 : 36}px Rubik, system-ui, sans-serif`;
    ctx.strokeText(tx.text, 0, 0);
    ctx.fillStyle = tx.color; ctx.fillText(tx.text, 0, 0);
    if (tx.label) {
      ctx.font = "900 19px Rubik, system-ui, sans-serif";
      ctx.strokeText(tx.label, 0, -29);
      ctx.fillStyle = "#fff"; ctx.fillText(tx.label, 0, -29);
    }
    ctx.restore();
  }
}

// --- round and screen lifecycle ----------------------------------------------
let lastT = 0;
let frameId = 0;
let milestone = "";
let milestoneUntil = 0;

function practiceFrame(dt, t) {
  const p = game.practice;
  const step = p.step, first = p.firstCut;
  game.time += dt * game.pace;
  game.events = p.update(game.time, tip, trail, CFG.MIN_SLICE_SPEED * K * game.pace);
  if (step === p.step && first === p.firstCut && !game.events.length) return;
  p.layout(W, H, K);
  if (step !== p.step || p.retry) trail.length = 0;
  if (step !== p.step && !game.events.length) chirp(540, 880, .16);
  if (p.done) {
    game.completedAt = t;
    disableTutorial();
  }
  updateCoach();
}

function updateCoach() {
  const { step, firstCut, retry, done } = game.practice;
  if (done) {
    coach.hidden = true;
    byId("step").textContent = "All done!";
    return;
  }
  byId("step").textContent = `${step + 1} / ${lessons.length} · ${lessons[step]}`;
  const aim = mode === "cam"
    ? "Raise one hand. Either hand works. Move the gold ring on your index fingertip into the target."
    : "Move your mouse into the ring or touch it. Take your time. No lives to lose.";
  const prompts = [
    ["Find your blade", aim],
    ["On target!", "Swipe quickly through the apple for 10 points."],
    firstCut !== null
      ? ["Orange sliced!", "Move into the ring below. Stay clear of the bomb."]
      : [retry ? "Bomb hit. Try again!" : "Dodge the bomb", "A bomb ends a real round. Swipe vertically through the orange only."],
    [retry ? "Almost! Try both together" : "Go for a combo", "Sweep through both fruit to earn 5 extra points on the second cut."],
  ];
  coach.classList.toggle("retry", retry);
  coach.firstElementChild.textContent = prompts[step][0];
  coach.lastElementChild.textContent = prompts[step][1];
}

function updateTracking(t) {
  if (mode !== "cam") return;
  // Brief detection gaps stop the clock immediately, without flickering the prompt.
  if (!tip && hasTracked && t - tipSeenAt < .25) return;
  // Give recovery instructions the whole line on narrow screens.
  let text = "Tracking lost · Show one hand to resume";
  if (tip || !hasTracked) {
    text = tip ? "✓ Blade ready" : "Show one hand";
    if (portrait?.status === "slow") text += " · Cutout off (slow)";
    if (portrait?.status === "unavailable") text += " · Cutout unavailable";
    if (portrait?.status === "loading") text += " · Loading cutout…";
  }
  if (tracking.textContent !== text) {
    tracking.textContent = text;
    tracking.classList.toggle("lost", !tip);
  }
}

function updateCounters() {
  score.textContent = game.score.toLocaleString();
  byId("level").textContent = game.run ? `Lv ${game.run.stage.level}` : `Stage ${game.throws.stage.level}`;
  if (game.run) {
    byId("count").textContent = `${game.sliced} / ${game.run.stage.goal}`;
    byId("progress").max = game.run.stage.goal;
    byId("progress").value = game.sliced;
  }
  lives.setAttribute("aria-label", `${game.lives} of ${CFG.STARTING_LIVES} lives left`);
  Array.from(lives.children).forEach((heart, index) => heart.classList.toggle("lost", index >= game.lives));
}

function syncMusic() {
  const state = music?.sync(game.clock) ?? "off";
  const { title } = game.clock.track;
  const label = state === "unavailable" ? `${title} · offline` : title;
  if (trackLabel.textContent !== label) trackLabel.textContent = label;
  trackLabel.classList.toggle("silent", state !== "playing");
  if (game.launched && !reducedMotion.matches) {
    trackLabel.animate([{ color: GOLD, transform: "scale(1.1)" }, { color: MINT, transform: "none" }], 180);
  }
}

function updateHud(t) {
  if (game.practice) return;
  // Yield the corners at the apex of a throw. The swipe surface stays active.
  const nearLeft = game.fruits.some(f => f.y - f.r < (game.run ? 175 : 140) && f.x - f.r < 180);
  const nearRight = game.fruits.some(f => f.y - f.r < 80 && f.x + f.r > W - 210);
  scoreboard.classList.toggle("near-fruit", nearLeft);
  lives.classList.toggle("near-fruit", nearRight);
  pauseButton.classList.toggle("near-fruit", nearRight);
  if (game.events.length) {
    updateCounters();
    if (game.levelUp) {
      const { level, title } = game.throws.stage;
      milestone = `★ Stage ${level} · ${title}`;
      milestoneUntil = t + 1.8;
      chirp(660, 990, .26, .13);
    }
    if (game.combo) combo.firstElementChild.textContent = `${game.combo}×`;
    if (!reducedMotion.matches) {
      const target = game.events.some(e => e.missed) ? lives : score;
      target.animate([{ transform: "scale(1.15)" }, { transform: "scale(1)" }], 220);
    }
  }
  if (combo.hidden !== (game.combo === 0)) combo.hidden = game.combo === 0;
  if (game.combo && !reducedMotion.matches) {
    const left = 1 - (t - game.lastSliceAt) / COMBO_WINDOW;
    combo.lastElementChild.style.transform = `scaleX(${left})`;
  }
  let message = "";
  if (game.run?.warning) message = game.run.warning;
  else if (t < milestoneUntil) message = milestone;
  else if (t < 2.4 && !game.sliced && (mode !== "cam" || hasTracked)) message = mode === "cam"
    ? "Swipe your index finger through fruit" : "Swipe fast or move your mouse • No click needed";
  hint.classList.toggle("milestone", t < milestoneUntil);
  hint.classList.toggle("warning", !!game.run?.warning);
  if (hint.textContent !== message) hint.textContent = message;
}

function showMenu(message = "") {
  cancelAnimationFrame(frameId);
  music?.stop();
  game.clock = null;
  game.run = null;
  game.state = State.MENU;
  game.fruits = [];
  game.practice = null;
  mixer.close();
  graduation.close();
  pauseDialog.close();
  stopCamera();
  resetBlade();
  hud.hidden = canvas.hidden = results.hidden = true;
  menu.hidden = false;
  if (selected) selectLevel(levels[progress.unlocked - 1]);
  feedback.textContent = "";
  statusEl.textContent = message;
  (mode === "pointer" ? btnPointer : btnCam).focus();
  mode = null;
}

function begin(practice = false) {
  cancelAnimationFrame(frameId);
  music?.stop();
  portrait?.reset();
  mixer.close();
  graduation.close();
  lastT = now();
  game.start(practice);
  displayBest();
  resetBlade();
  fx.halves = []; fx.particles = []; fx.cuts = []; fx.texts = [];
  fx.shake = fx.flash = fx.lifeLost = 0;
  hasTracked = false;
  milestoneUntil = 0;
  hint.textContent = "";
  menu.hidden = results.hidden = combo.hidden = true;
  guide.close();
  hud.hidden = canvas.hidden = false;
  tracking.hidden = mode !== "cam";
  updateTracking(lastT);
  scoreboard.hidden = lives.hidden = practice;
  byId("quota").hidden = !game.run;
  byId("lesson-bar").hidden = coach.hidden = !practice;
  pauseButton.classList.remove("near-fruit");
  if (practice) updateCoach();
  else {
    if (game.run) {
      milestone = `Level ${selected.level} · ${selected.title} · Slice ${selected.goal}`;
      milestoneUntil = 2.1;
    }
    trackLabel.textContent = game.clock.track.title;
    trackLabel.classList.add("silent");
    updateCounters();
    updateHud(0);
  }
  feedback.textContent = practice ? "Tutorial started." : game.run
    ? `${milestone}. Three lives.` : "Endless started. Three lives.";
  canvas.focus();
  if (document.hidden) togglePause();
  else frameId = requestAnimationFrame(frame);
}

function togglePause() {
  if (game.state !== State.PLAYING || graduation.open) return;
  resetBlade();
  if (pauseDialog.open) {
    enableAudio();
    lastT = now();
    pauseDialog.close();
    canvas.focus();
    frameId = requestAnimationFrame(frame);
  } else {
    cancelAnimationFrame(frameId);
    music?.stop();
    portrait?.reset();
    pauseDialog.showModal();
  }
}

function finish(t) {
  music?.stop();
  portrait?.reset();
  resetBlade();
  fx.overAt = t;
  game.fruits = [];
  hint.textContent = "";
  const won = game.state === State.CLEAR;
  const following = won ? levels[selected.level] : null;
  const label = selected ? `Level ${selected.level} · ${selected.title}` : `Stage ${game.throws.stage.level}`;
  game.record = game.score > currentBest();
  let saved = true;
  if (selected) {
    progress.record(selected.level, slow.checked, game.score, won);
    saved = save(campaignKey, JSON.stringify(progress));
  } else if (game.record) {
    bests.set(bestKey(), game.score);
    save(bestKey(), game.score);
  }
  displayBest();
  results.classList.toggle("won", won);
  byId("over").textContent = won ? following ? "Level clear!" : "Grove master!" : "Game over";
  const path = byId("path");
  path.hidden = !selected;
  if (selected) {
    path.replaceChildren(...levels.map(({ level }) => {
      const pip = document.createElement("i");
      pip.classList.toggle("filled", level <= progress.cleared);
      pip.classList.toggle("here", level === selected.level);
      return pip;
    }));
    path.setAttribute("aria-label", `${progress.cleared} of ${levels.length} levels cleared`);
  }
  byId("record").textContent = game.record ? "★ New best! ★" : "Final score";
  const summary = won ? `${progress.cleared}/${levels.length} cleared` : label;
  byId("recap").textContent = `${slow.checked ? "Slow" : "Standard"} · ${summary} · Bombs dodged: ${game.dodged}`
    + (saved ? "" : " · Progress for this session only");
  byId("reason").querySelector("use").setAttribute("href", won ? "#cup" : game.lives ? "#bomb" : "#heart");
  byId("reason").querySelector("span").textContent = won
    ? following ? `${label} complete` : "All 16 levels complete!"
    : game.lives ? "You sliced a bomb!" : "Three misses. Out of lives!";
  next.hidden = !following;
  if (following) {
    next.firstElementChild.textContent = `Next level · ${following.level}`;
    const preview = document.createElement("small");
    preview.textContent = `${following.title} · Slice ${following.goal}`;
    next.firstElementChild.append(preview);
  }
  replay.className = following ? "plain" : "action gold";
  replay.textContent = selected ? won ? "Replay level" : `Retry level ${selected.level}` : "Play again";
  byId("change").textContent = mode === "cam" ? "Stop camera & menu" : "Main menu";
  byId("total").textContent = game.score.toLocaleString();
  byId("sliced").textContent = selected ? `${game.sliced}/${selected.goal}` : game.sliced;
  byId("chain").textContent = game.topCombo ? `${game.topCombo}×` : "—";
}

function showResults() {
  hud.hidden = canvas.hidden = true;
  results.hidden = false;
  results.scrollTop = 0;
  feedback.textContent = `${byId("over").textContent}. ${byId("reason").textContent} Final score ${game.score}.`;
  (next.hidden ? replay : next).focus();
  if (game.state === State.CLEAR) {
    chirp(520, 660, .14);
    chirp(660, 780, .15, .12);
    chirp(780, 1040, .35, .24);
  } else if (game.record) {
    chirp(520, 780, .2);
    chirp(780, 1040, .3, .14);
  }
}

function frame() {
  const t = now();
  const dt = Math.min(.05, t - lastT);
  lastT = t;
  if (game.state === State.PLAYING) {
    ageTrail(t);
    if (mode === "cam" && !game.practice?.done) {
      try { trackHand(t); } catch {
        showMenu("Tracking interrupted. Retry or choose mouse / touch.");
        return;
      }
      updateTracking(t);
    }
    game.events = [];
    if (game.practice?.done) {
      if (t - game.completedAt >= .55) {
        portrait?.reset();
        graduation.showModal();
        return;
      }
    } else if (mode !== "cam" || tip) {
      if (game.practice) practiceFrame(dt, t);
      else {
        game.update(dt, trail);
        if (game.state === State.PLAYING) syncMusic();
      }
    } else music?.stop();
    for (const e of game.events) {
      if (e.missed) missFx(e);
      else if (e.bomb) spawnBombFx(e);
      else spawnSliceFx(e);
    }
    updateHud(game.time);
    if (game.state !== State.PLAYING) finish(t);
  } else if (t - fx.overAt >= .65) {
    // Let the last miss or explosion land before exposing replay to a tap.
    showResults();
    return;
  }
  updateFx(dt);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawBackdrop();
  ctx.save();
  if (fx.shake > 0 && !reducedMotion.matches) {
    const m = fx.shake * 14 * K;
    ctx.translate(rand(-m, m), rand(-m, m));
  }
  drawFruits(t);
  drawHalves();
  drawParticles();
  drawCuts();
  ctx.restore();
  if (fx.flash > 0 && !reducedMotion.matches) {
    ctx.fillStyle = `rgba(255,174,98,${fx.flash * .32})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (game.state === State.PLAYING) drawBlade(t);
  drawTexts();
  frameId = requestAnimationFrame(frame);
}

// --- wiring ------------------------------------------------------------------
function disableTutorial() {
  tutorial.checked = false;
  save("fnc-tutorial", "off");
}

tutorial.addEventListener("change", () => save("fnc-tutorial", tutorial.checked ? "on" : "off"));
campaign.addEventListener("click", openMap);
endless.addEventListener("click", () => selectLevel(null));
byId("back").addEventListener("click", () => levelMap.close());
byId("reset").addEventListener("click", () => byId("confirm").showModal());
byId("cancel-reset").addEventListener("click", () => byId("confirm").close());
byId("erase").addEventListener("click", () => {
  progress = new Progress();
  const saved = save(campaignKey, JSON.stringify(progress));
  byId("confirm").close();
  levelMap.close();
  selectLevel(levels[0]);
  openMap();
  if (!saved) byId("clears").textContent = "Storage unavailable · Reset for this session only";
});
for (const input of document.querySelectorAll('[name="pace"]')) {
  input.addEventListener("change", () => {
    save("fnc-pace", input.value);
    displayBest();
  });
}
function changeSound() {
  save("fnc-sound", masterOn.checked ? "on" : "off");
  save("fnc-music", musicOn.checked ? "on" : "off");
  save("fnc-volume", volume.value);
  mix();
  enableAudio();
}

for (const button of document.querySelectorAll("[data-mixer]")) {
  button.addEventListener("click", () => {
    mix();
    mixer.showModal();
  });
}
for (const control of [masterOn, musicOn, volume]) control.addEventListener("input", changeSound);
sound.addEventListener("click", () => {
  masterOn.checked = !masterOn.checked;
  changeSound();
  chirp(520, 840, .18);
});
byId("help").addEventListener("click", () => guide.showModal());
btnCam.addEventListener("click", () => { enableAudio(); startCamera(); });
btnPointer.addEventListener("click", () => {
  enableAudio();
  stopCamera();
  mode = "pointer";
  begin(tutorial.checked);
});
function playRound() {
  enableAudio();
  begin();
}
byId("skip").addEventListener("click", () => { disableTutorial(); playRound(); });
byId("start-round").addEventListener("click", playRound);
byId("retry").addEventListener("click", () => begin(true));
byId("leave").addEventListener("click", () => showMenu());
graduation.addEventListener("cancel", (e) => { e.preventDefault(); showMenu(); });
pauseButton.addEventListener("click", togglePause);
byId("resume").addEventListener("click", togglePause);
pauseDialog.addEventListener("cancel", (e) => { e.preventDefault(); togglePause(); });
byId("quit").addEventListener("click", () => showMenu());
replay.addEventListener("click", playRound);
next.addEventListener("click", () => {
  if (game.state !== State.CLEAR || results.hidden || next.hidden) return;
  selectLevel(levels[selected.level]);
  playRound();
});
byId("change").addEventListener("click", () => showMenu());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && !pauseDialog.open) togglePause();
});
window.addEventListener("pagehide", () => showMenu());
window.addEventListener("keydown", (e) => {
  if (guide.open || mixer.open || levelMap.open || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.code === "KeyM") {
    musicOn.checked = !musicOn.checked;
    changeSound();
    feedback.textContent = music?.muted || !music ? "Music muted." : "Music on.";
  }
  if (e.code === "KeyP") togglePause();
  if (e.key === "Escape" && (pauseDialog.open || graduation.open)) return;
  if ((e.key === "Escape" || e.code === "KeyQ") && (game.state !== State.MENU || btnCam.disabled)) showMenu();
  if (e.code === "Space" && !results.hidden && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    (next.hidden ? replay : next).click();
  }
});

mix();
selectLevel(selected);
resize();
