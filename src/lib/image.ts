/**
 * Browser-side photo preparation with Canvas. Phone photos are downscaled,
 * rotated, optionally cropped and adjusted (photo-fix), and exported as
 * JPEG. Build-time thumbnails are handled by sharp.
 */

import type { PhotoFix } from "./photo-fix";
import {
  JPEG_QUALITY,
  photoContext,
  renderPhoto,
  type PhotoJob,
} from "./photo-render";
export { scaleFor, MAX_SIDE, JPEG_QUALITY } from "./photo-render";

export interface PreparedImage {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
}

export async function loadImageFile(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not read that photo"));
      img.src = url;
    });
    return img;
  } finally {
    // Safe to revoke after load. The element keeps its decoded pixels.
    URL.revokeObjectURL(url);
  }
}

type Exported = Omit<PreparedImage, "previewUrl">;

async function inWorker(img: HTMLImageElement, job: PhotoJob) {
  const worker = new Worker(new URL("./photo-worker.ts", import.meta.url), {
    type: "module",
  });
  let bitmap: ImageBitmap | undefined;
  let timer: number | undefined;
  try {
    const input = await createImageBitmap(img);
    bitmap = input;
    return await new Promise<Exported>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Exported | null>) => {
        if (e.data?.blob.size) resolve(e.data);
        else reject(new Error("Photo worker failed"));
      };
      worker.onerror = (e) => {
        e.preventDefault();
        reject(new Error(e.message));
      };
      worker.onmessageerror = reject;
      timer = window.setTimeout(
        () => reject(new Error("Photo worker stalled")),
        30000,
      );
      worker.postMessage({ input, job }, [input]);
    });
  } finally {
    window.clearTimeout(timer);
    bitmap?.close();
    worker.terminate();
  }
}

async function exportPhoto(
  img: HTMLImageElement,
  job: PhotoJob,
): Promise<Exported> {
  if (
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof createImageBitmap === "function"
  ) {
    try {
      return await inWorker(img, job);
    } catch {
      // Worker scripts, transferable bitmaps or offscreen JPEG may be unavailable.
    }
  }
  const canvas = renderPhoto(img, job, () => document.createElement("canvas"));
  const { width, height } = canvas;
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result === null
            ? reject(new Error("Export failed"))
            : resolve(result),
        "image/jpeg",
        JPEG_QUALITY,
      );
    });
    return { blob, width, height };
  } finally {
    canvas.width = 0;
  }
}

export async function prepareImage(
  img: HTMLImageElement,
  rotationDeg: 0 | 90 | 180 | 270 = 0,
  fix: PhotoFix | null = null,
  dims: { widthIn: number | null; heightIn: number | null } = {
    widthIn: null,
    heightIn: null,
  },
): Promise<PreparedImage> {
  const result = await exportPhoto(img, { rotation: rotationDeg, fix, dims });
  return { ...result, previewUrl: URL.createObjectURL(result.blob) };
}

/** A small JPEG data URL of a photo, for the writing helper: 1024px on the
 * long side is plenty to see a painting and keeps the upload ~150 KB. */
export async function smallJpegDataUrl(
  src: Blob,
  maxSide = 1024,
): Promise<string> {
  const bitmap = await createImageBitmap(src);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("Could not read that photo");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** The same picture as a JPEG file, for sharing: Instagram and others can
 * refuse the AVIF and WebP the site shows. A JPEG passes through as is. */
export async function asJpeg(src: Blob): Promise<Blob> {
  if (src.type === "image/jpeg") return src;
  const bitmap = await createImageBitmap(src);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = photoContext(canvas);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return await new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b === null
          ? reject(new Error("Could not read that photo"))
          : resolve(b),
      "image/jpeg",
      0.9,
    ),
  );
}
