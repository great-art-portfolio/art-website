/** The photo is contained, the camera feed covers the view. Placement and
 * export must agree about the edges of the visible wall in both cases. */
export function wallBounds(view: HTMLElement, still: HTMLImageElement) {
  const box = view.getBoundingClientRect();
  if (still.hidden || !still.naturalWidth) return box;
  const fit = Math.min(
    box.width / still.naturalWidth,
    box.height / still.naturalHeight,
  );
  const width = still.naturalWidth * fit;
  const height = still.naturalHeight * fit;
  return {
    width,
    height,
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
  };
}

const name = "wall-preview.jpg";
const type = "image/jpeg";
export function canSharePreview() {
  try {
    return (
      typeof navigator.share === "function" &&
      navigator.canShare?.({ files: [new File([""], name, { type })] }) === true
    );
  } catch {
    return false;
  }
}

export function savePreview(file: File) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Capture only the wall and painting, without controls, black bars,
 * source metadata or any portion of the feed outside the visible crop. */
export async function capturePreview(
  view: HTMLElement,
  still: HTMLImageElement,
  video: HTMLVideoElement,
  art: HTMLImageElement,
) {
  const wall = wallBounds(view, still);
  const picture = art.getBoundingClientRect();
  const live = still.hidden;
  const sourceWidth = live ? video.videoWidth : still.naturalWidth;
  const sourceHeight = live ? video.videoHeight : still.naturalHeight;
  if (
    !sourceWidth ||
    !sourceHeight ||
    !picture.width ||
    !wall.height ||
    !wall.width
  )
    throw new Error("Preview unavailable");
  const cover = Math.max(wall.width / sourceWidth, wall.height / sourceHeight);
  const scale = Math.min(1 / cover, 1920 / Math.max(wall.width, wall.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(wall.width * scale));
  canvas.height = Math.max(1, Math.round(wall.height * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.scale(canvas.width / wall.width, canvas.height / wall.height);
    const w = sourceWidth * cover;
    const h = sourceHeight * cover;
    ctx.drawImage(
      live ? video : still,
      (wall.width - w) / 2,
      (wall.height - h) / 2,
      w,
      h,
    );
    ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
    ctx.shadowOffsetX = 2 * scale;
    ctx.shadowOffsetY = 5 * scale;
    ctx.shadowBlur = 10 * scale;
    ctx.drawImage(
      art,
      picture.left - wall.left,
      picture.top - wall.top,
      picture.width,
      picture.height,
    );
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, 0.9),
    );
    if (!blob?.size) throw new Error("Could not export preview");
    return new File([blob], name, { type });
  } finally {
    canvas.width = 0;
  }
}
