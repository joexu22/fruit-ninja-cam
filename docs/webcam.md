# Browser webcam: requirements and limits

Use the existing web game over **HTTPS or localhost**. The host serves static files. No desktop game, plug-in, native helper, inference endpoint or background service is required. Opening `index.html` directly as a file is not a supported setup.

## What runs where

- **Mouse/touch:** the game uses Canvas 2D, JavaScript modules and pointer events. Choosing pointer play from the start doesn't request the camera or load the vision models.
- **Webcam:** allow video access in a secure browser context. The game requests no microphone. MediaPipe Tasks Vision 0.10.14 (JavaScript and WebAssembly from jsDelivr) and the hand model (Google Storage) must be reachable or cached. Hand Landmarker runs in the page on the original video. It tries the GPU delegate, then CPU if initialization fails. CPU mode still needs a compatible browser graphics stack. If camera access, the runtime or tracking fails, use mouse/touch.
- **Forest cutout:** an optional dedicated browser worker loads the bundled [Selfie Segmenter](../README.md#browser-version) and runs CPU inference. It needs workers, dynamic import, `OffscreenCanvas` with 2D rendering and transferable image bitmaps. Blocked scripts, missing APIs or a missing model leave the tracked blade over the grove. The HUD reports that the cutout is off. The game never substitutes an unmasked video feed.

The page passes a small bitmap to its own worker and gets an alpha mask back. Frames, masks and landmarks aren't posted to a server, recorded or saved in browser storage. Asset downloads still require network requests. Segmentation is a visual effect, not guaranteed redaction: background fragments can appear around edges.

## Work limits

- Request 1280 × 720 at 30 fps as a preference, not a hardware requirement. Hand inference takes at most one sample per 1/30-second time slot. It checks `totalVideoFrames` to skip repeat frames, or playback time if the counter is absent or zero. Rendering and the beat clock don't wait for a segmentation result.
- Keep only one segmentation request outstanding. The worker gets 256 × 256 pixels. The matching display snapshot has a longest edge of at most 768 pixels. A cutout expires 180 ms after capture.
- Start with at least 50 ms between cutout requests (at most 20/s). After three consecutive samples with mask latency above 40 ms or hand inference above 20 ms, increase that gap to 100 ms (at most 10/s) for the camera session.
- Three consecutive samples above 100 ms for the mask or 33 ms for hand inference disable the cutout. A 12-second startup timeout or a one-second unanswered frame also stops the worker. Return to the menu and choose webcam again to retry.
- Pausing, losing visibility or reaching results stops new inference requests. Old masks are discarded across pauses, resizes and level changes. A missing hand freezes play while detection continues looking for it. The camera stays open for resume or replay; returning to the menu or leaving the page stops the stream and worker.

## Local checks, not device guarantees

Chromium 158 on macOS, synthetic 720p video at 30 fps, both real models, approximately five seconds per warm run. Times below are median / 95th percentile. Hand time measures the synchronous detection call; mask time measures capture to worker reply, not display or total gesture latency.

- **Default:** 148 hand calls (7.5 / 10.5 ms), 75 masks (7.4 / 15.3 ms).
- **DevTools 4× CPU slowdown:** 151 hand calls (9.4 / 13.0 ms), 74 masks (8.2 / 14.3 ms). This does not emulate a specific phone or uniformly slow the GPU and worker.
- **Simulated GPU initialization failure:** the real CPU fallback made 146 hand calls (18.7 / 25.4 ms). The effect backed off to 100 ms spacing: 48 masks (7.1 / 43.9 ms).

With workers and the frame counter disabled, simulated fingertip swipes cleared level 1 without a camera layer. Separate checks covered a missing model, slow replies, pause/resume and stream cleanup. Run `node --test tests/portrait.test.mjs` for deterministic checks; it doesn't access a camera.

These checks did not measure recognition accuracy with real hands, battery use or sustained thermal limits. Safari, Firefox and physical mobile devices were not tested. For a device check, try the tutorial, sweep a pair, pause and resume, then return to the menu and confirm the camera indicator turns off.
