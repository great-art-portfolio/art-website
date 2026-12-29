/** Fullscreen only. The standalone image's naturalWidth is the actual
 * decoded width, unlike a responsive image's density-adjusted width. */
export function wireZoom(box: HTMLDialogElement, photo: HTMLImageElement) {
  if (!photo.dataset.original || !photo.dataset.pixels || photo.dataset.zoom)
    return;
  photo.dataset.zoom = "fit";
  let zoom = 1;
  let x = 0;
  let y = 0;
  let requested = false;

  async function sharpen() {
    // This dialog is reused for the main photo and each close-up.
    const original = photo.dataset.original ?? "";
    const pixels = Number(photo.dataset.pixels);
    if (
      requested ||
      zoom <= 1 ||
      !photo.naturalWidth ||
      pixels <= photo.naturalWidth ||
      photo.clientWidth * zoom * window.devicePixelRatio <= photo.naturalWidth
    )
      return;
    requested = true;
    const detail = new Image();
    detail.src = original;
    try {
      await detail.decode();
      if (
        box.open &&
        zoom > 1 &&
        photo.isConnected &&
        photo.dataset.original === original
      ) {
        // A small preview can be narrower than the screen. Keep its
        // fitted size so swapping in the original doesn't move the crop.
        photo.style.maxWidth = `min(100vw, ${photo.naturalWidth}px)`;
        photo.src = original;
      }
    } catch {
      // Keep the visible image. Retry on the next zoom, never on each drag.
    }
  }
  photo.addEventListener("load", () => void sharpen());

  // Coordinates are relative to the middle of the fullscreen dialog.
  // Hold the point under the pinch centre or cursor as the scale changes.
  function move(scale: number, cx = 0, cy = 0, dx = 0, dy = 0) {
    const w = photo.clientWidth;
    const h = photo.clientHeight;
    if (!w || !h) return;
    const next = Math.max(1, Math.min(scale, Number(photo.dataset.pixels) / w));
    const factor = next / zoom;
    const clamp = (v: number, overflow: number) => {
      const edge = Math.max(0, overflow / 2);
      return Math.max(-edge, Math.min(edge, v));
    };
    x = clamp(cx + (x - cx) * factor + dx, w * next - box.clientWidth);
    y = clamp(cy + (y - cy) * factor + dy, h * next - box.clientHeight);
    zoom = next;
    photo.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    photo.dataset.zoom = zoom > 1 ? "in" : "fit";
    if (zoom === 1) requested = false;
    void sharpen();
  }

  const points = new Map<number, PointerEvent>();
  let dragged = false;
  let touch = false;
  photo.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || points.size >= 2) return;
    // WebKit can report the click following a touch as a mouse click.
    touch = e.pointerType === "touch";
    dragged = points.size > 0;
    points.set(e.pointerId, e);
    photo.setPointerCapture(e.pointerId);
  });
  photo.addEventListener("pointermove", (e) => {
    const old = points.get(e.pointerId);
    if (!old) return;
    const dx = e.clientX - old.clientX;
    const dy = e.clientY - old.clientY;
    const other = [...points.values()].find((p) => p !== old);
    if (other) {
      const span = (p: PointerEvent) =>
        Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      const cx = (old.clientX + other.clientX - box.clientWidth) / 2;
      const cy = (old.clientY + other.clientY - box.clientHeight) / 2;
      move((zoom * span(e)) / Math.max(1, span(old)), cx, cy, dx / 2, dy / 2);
    } else if (zoom > 1) {
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      dragged = true;
      move(zoom, 0, 0, dx, dy);
    }
    points.set(e.pointerId, e);
  });
  photo.addEventListener("lostpointercapture", (e) =>
    points.delete(e.pointerId),
  );
  photo.addEventListener("click", (e) => {
    if (dragged) {
      e.stopPropagation();
      return;
    }
    // An ordinary phone tap still closes the fitted photo.
    if (
      zoom === 1 &&
      (touch || (e instanceof PointerEvent && e.pointerType === "touch"))
    )
      return;
    e.stopPropagation();
    move(
      zoom > 1 ? 1 : 2,
      e.clientX - box.clientWidth / 2,
      e.clientY - box.clientHeight / 2,
    );
  });
  photo.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      move(
        zoom * (e.deltaY < 0 ? 1.25 : 0.8),
        e.clientX - box.clientWidth / 2,
        e.clientY - box.clientHeight / 2,
      );
    },
    { passive: false },
  );
  box.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case "+":
      case "=":
        move(zoom * 1.5);
        break;
      case "-":
        move(zoom / 1.5);
        break;
      case "0":
        move(1);
        break;
      case "ArrowLeft":
        move(zoom, 0, 0, 64);
        break;
      case "ArrowRight":
        move(zoom, 0, 0, -64);
        break;
      case "ArrowUp":
        move(zoom, 0, 0, 0, 64);
        break;
      case "ArrowDown":
        move(zoom, 0, 0, 0, -64);
        break;
      default:
        return;
    }
    e.preventDefault();
  });
  // Rotation or leaving browser fullscreen can change the pan limits.
  new ResizeObserver(() => {
    if (box.open && zoom > 1) move(zoom);
  }).observe(box);
  box.addEventListener("close", () => {
    // A quick Space after Escape can reopen the dialog before its queued
    // close event. Reset the crop but leave that new preview in place.
    points.clear();
    touch = false;
    requested = false;
    zoom = 1;
    x = y = 0;
    photo.style.transform = "";
    photo.style.maxWidth = "";
    photo.dataset.zoom = "fit";
    if (!box.open) photo.removeAttribute("src");
  });
}
