# Fruit Ninja Cam

### ▶ [Play it in your browser: fruit-ninja-cam-one.vercel.app](https://fruit-ninja-cam-one.vercel.app)

Webcam or mouse/touch. Hand tracking runs on your device, and no video is uploaded.

This game was designed through rage prompting.

**Webcam Fruit Ninja** powered by [Google MediaPipe Hand Landmarker](https://developers.google.com/mediapipe/solutions/vision/hand_landmarker). Your **index fingertip** (landmark 8) is the blade — swipe to slice falling fruit, dodge bombs, keep 3 lives.

Mac-first scaffold (OpenCV + MediaPipe Python Tasks). The same Hand Landmarker `.task` model runs on **Android / iOS / Web** via MediaPipe Tasks — this repo is a clean Python reference you can port.

![Python 3.10+](https://img.shields.io/badge/python-3.10+-blue)
![MediaPipe Tasks](https://img.shields.io/badge/MediaPipe-Tasks%20Vision-green)
![License MIT](https://img.shields.io/badge/license-MIT-lightgrey)

![Gameplay](docs/screenshot-play.jpg)

> Screenshots are rendered headless by `scripts/render_preview.py` over a synthetic
> stand-in for the webcam feed — in the real thing that backdrop is you.

## Features

- **Index-fingertip blade trail** — MediaPipe Tasks `HandLandmarker` in `VIDEO` mode
- **Mirrored webcam** (selfie view) so motion feels natural
- **Fruit + bombs**, gravity arcs, combo scoring, 3 lives
- **Lit fruit sprites** that split into two halves with juice, sparks and screen shake
- **SPACE** start / restart · **Q** (or Esc) quit
- Model downloaded by script (not committed) — idempotent `scripts/download_models.py`
- Unit-tested game logic (collision, scoring, bomb game-over, missed fruit) — no camera required

## Browser version

Play the [16-level campaign](docs/campaign.md) or choose **Endless**. Each campaign level has its own fruit target and throw pattern. Unlocks and best scores stay on this device.

Open the game over HTTPS or localhost in a current browser. **No app, native helper or inference server is needed.** The browser downloads the MediaPipe runtime and hand model when you choose webcam. Frames aren't uploaded or saved.

Webcam mode puts you in the bamboo grove. Hand tracking uses the original video; an optional browser worker cuts you out of the room. Edges can be imperfect. If the effect is unavailable or slow, you can still play with the tracked blade over the forest. Mouse/touch needs no camera or models. See [browser requirements, performance limits and fallback tests](docs/webcam.md).

The bundled [Google MediaPipe Selfie Segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) is the unmodified [square FP16 v1 model](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite), distributed under [Apache 2.0](web/selfie_segmenter.LICENSE.txt). Its [model card](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square) lists the SHA-256 checked by `tests/portrait.test.mjs`.

The four instrumentals **Dojo Chop**, **Blade Rhythm**, **Bamboo Slice** and **Ninja Dojo** were supplied by the project creator as Google Flow Music (Lyria) generations. The original MP3s include their embedded cover art. See [soundtrack measurements and level cues](docs/music.md) and [Flow Music usage terms](https://www.flowmusic.app/pricing).

`web/` contains only static files. For local development, any static host works; this optional example just serves files and does no camera processing:

```bash
python3 -m http.server -d web 8000   # then open http://localhost:8000
```

For Git-based hosting on Vercel, the project Root Directory is `web/`. No build step is needed.

## Quickstart (macOS)

```bash
# 1. Clone
git clone https://github.com/joexu22/fruit-ninja-cam.git
cd fruit-ninja-cam

# 2. Create a venv (recommended)
python3 -m venv .venv
source .venv/bin/activate

# 3. Install package + download hand_landmarker.task
make setup

# 4. Play
make run
# or: python -m fruit_ninja_cam
```

### macOS camera permission

The first launch will prompt for camera access. If the window stays black:

1. **System Settings → Privacy & Security → Camera**
2. Enable **Terminal**, **iTerm2**, or your IDE (VS Code / Cursor / PyCharm)
3. Quit and relaunch the app (permission changes apply to new processes)

### Tests

```bash
make test
```

### Preview the visuals without a webcam

The renderer is driven by a scripted fingertip over a synthetic backdrop, so you
can iterate on the art headless:

```bash
make preview                                  # stills into preview/
python scripts/render_preview.py --video      # 12s demo.mp4
python scripts/render_preview.py --sheet      # contact sheet of every fruit
python scripts/render_preview.py --hero       # composed action still
```

![Fruit art sheet](docs/art-sheet.png)

## Controls

| Key | Action |
|-----|--------|
| `SPACE` | Start game / restart after game over |
| `Q` / `Esc` | Quit |

Swipe quickly through fruit with your **index finger**. Hitting a **bomb** ends the run. Letting fruit fall off the bottom costs a life.

## How it works

```
Webcam frame ──flip──► HandTracker (MediaPipe landmark 8)
                              │
                              ▼  timed tip trail
                         Game.update (gravity, spawn, segment↔circle slice)
                              │
                              ▼
                         render overlays ──► imshow
```

1. **`hand_tracker.py`** — MediaPipe Tasks Vision `HandLandmarker` (`RunningMode.VIDEO`). Converts normalized landmark 8 → pixels; keeps a short timestamped trail. Falls back to legacy `mp.solutions.hands` if Tasks imports are unavailable.
2. **`game.py`** — Pure logic: `Fruit` / bomb dataclasses, spawn cadence, gravity, trail-segment vs circle collision with a **minimum slice speed**, score / lives / `MENU | PLAYING | GAME_OVER`. Emits a `SliceEvent` carrying the fruit's geometry and the blade angle.
3. **`theme.py`** — Bakes the fruit art (see below) and holds the palette.
4. **`effects.py`** — Transient VFX: flying halves, juice, sparks, shockwaves, screen shake.
5. **`gfx.py`** — Compositing primitives: alpha/additive blits, frosted panels, stencil text.
6. **`render.py`** — `Renderer` composites a frame: backdrop treatment, fruit, blade, VFX, HUD, menus.
7. **`main.py`** — Camera loop wiring tracker + game + render.

### How the fruit is drawn

There are no image assets. Each fruit is baked once per (kind, radius) and then
alpha-blitted every frame:

1. Draw a **silhouette** — a disc, the banana's crescent, the grape cluster.
2. Run a **distance transform** over it and map distance to height, which fakes a
   rounded surface; the gradient of that height field gives surface normals.
3. Light those normals with **Lambert + specular + rim**, over an albedo that
   carries the watermelon's stripes, the citrus speckle and the grape creases.
4. Bake at 3× and downsample for clean edges.

One shading path therefore covers every shape, and slicing reuses it: a cut
sprite is masked into two halves with a foreshortened inner face composited
along the cut, so a sliced watermelon shows red flesh and seeds.

The webcam feed is dimmed, desaturated and vignetted (`BACKDROP_*` in
`config.py`) so the art stays legible over any room lighting.

### Model

Official Google float16 bundle (not in git):

```
https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task
```

Saved to `models/hand_landmarker.task` by `scripts/download_models.py`.

## Project layout

```
fruit-ninja-cam/
  README.md
  LICENSE
  pyproject.toml
  Makefile
  .gitignore
  docs/                     # screenshots used by this README
  scripts/download_models.py
  scripts/render_preview.py # headless renderer preview / screenshot generator
  src/fruit_ninja_cam/
    __init__.py
    __main__.py
    main.py
    hand_tracker.py
    game.py
    theme.py
    effects.py
    gfx.py
    render.py
    config.py
  tests/test_game_logic.py
  tests/test_render.py
```

![Title screen](docs/screenshot-menu.jpg)

## Android-ready note

This demo uses the same **MediaPipe Tasks Hand Landmarker** model and landmark indices as Google’s Android / iOS samples. A mobile port can reuse:

- Landmark **8** as the blade tip
- Segment–circle slice tests against projected fruit
- The downloaded `hand_landmarker.task` asset (or the Gradle download task from [mediapipe-samples](https://github.com/google-ai-edge/mediapipe-samples))

Python here is the fastest way to iterate on feel; MediaPipe keeps inference portable.

## Interview / demo talking points

- End-to-end **ML → interaction → game loop** with a production Google model
- **Tasks API** (not only legacy solutions), VIDEO timestamps, trail-based slash detection
- Separated **pure game logic** (unit-tested) from I/O and rendering
- **Procedural sprite art** — normals faked from a distance transform, so every fruit
  is lit by one shading path and there are no binary assets in the repo
- Renderer is testable and previewable **headless**, on an injectable clock
- Mac-first DX: Makefile, editable install, camera permission docs

## Requirements

- Python 3.10+
- Webcam
- Dependencies: `mediapipe`, `opencv-python`, `numpy` (see `pyproject.toml`)

## License

Project code: MIT © 2026 Joe Xu — see [LICENSE](LICENSE). The code license does not grant rights to the bundled model, soundtrack or embedded artwork; see the credits above.
