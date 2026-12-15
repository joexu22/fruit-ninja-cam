// Classic worker: the existing MediaPipe WASM loader uses importScripts.
// All model work is local; only the small alpha matte goes back to the game.
let segmenter;

self.onmessage = async ({ data: { vision, frame, time } }) => {
  try {
    if (vision) {
      const { FilesetResolver, ImageSegmenter } = await import(`${vision}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${vision}/wasm`);
      segmenter = await ImageSegmenter.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: new URL("./selfie_segmenter.tflite", self.location.href).href,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
      self.postMessage({ ready: true });
      return;
    }

    // The callback form releases MediaPipe's mask when we return. The square
    // selfie model has one confidence channel: 1 is person, 0 is background.
    segmenter.segmentForVideo(frame, time, result => {
      const mask = result.confidenceMasks[0];
      const confidence = mask.getAsFloat32Array();
      const matte = new ImageData(mask.width, mask.height);
      for (let i = 0; i < confidence.length; i++) {
        // A soft edge keeps hair and fingertips from flickering at a hard cutoff.
        const a = Math.max(0, Math.min(1, (confidence[i] - .35) / .4));
        matte.data[4 * i + 3] = 255 * a * a * (3 - 2 * a);
      }
      self.postMessage({ matte }, [matte.data.buffer]);
    });
  } catch {
    self.postMessage({ failed: true });
  } finally {
    frame?.close();
  }
};
