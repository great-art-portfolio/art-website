import { JPEG_QUALITY, renderPhoto, type PhotoJob } from "./photo-render";

self.onmessage = async ({
  data,
}: MessageEvent<{ input: ImageBitmap; job: PhotoJob }>) => {
  const { input, job } = data;
  try {
    const canvas = renderPhoto(input, job, () => new OffscreenCanvas(1, 1));
    const blob = await canvas.convertToBlob({
      type: "image/jpeg",
      quality: JPEG_QUALITY,
    });
    self.postMessage({ blob, width: canvas.width, height: canvas.height });
  } catch {
    self.postMessage(null);
  } finally {
    input.close();
  }
};
