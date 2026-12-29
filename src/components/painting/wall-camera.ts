import {
  wallBounds,
  capturePreview,
  canSharePreview,
  savePreview,
} from "./wall-share";
import { retryUrl } from "../../lib/photo-source";
import { $ } from "../../lib/dom";

/** Manual wall preview. Keep the picture inside the visible part of the
 * wall photo, including when the phone turns and the letterboxing changes. */
function positionArt(
  view: HTMLElement,
  art: HTMLImageElement,
  still: HTMLImageElement,
  size: HTMLInputElement,
) {
  let x = 0.5;
  let y = 0.5;
  const clamp = (value: number, edge: number) =>
    Math.max(edge, Math.min(1 - edge, value));
  const bounds = () => wallBounds(view, still);
  function draw() {
    if (art.hidden || !art.naturalWidth) return;
    const { width, height } = bounds();
    if (!width || !height) return;
    const ratio =
      (Math.min(width / art.naturalWidth, height / art.naturalHeight) *
        size.valueAsNumber) /
      100;
    const w = ratio * art.naturalWidth;
    const h = ratio * art.naturalHeight;
    x = clamp(x, w / width / 2);
    y = clamp(y, h / height / 2);
    art.style.width = w + "px";
    art.style.height = h + "px";
    art.style.left = view.clientWidth / 2 + (x - 0.5) * width + "px";
    art.style.top = view.clientHeight / 2 + (y - 0.5) * height + "px";
  }
  const fingers = new Map<number, PointerEvent>();
  let tap: PointerEvent | undefined;
  view.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || fingers.size >= 2 || art.hidden) return;
    tap = fingers.size === 0 ? e : undefined;
    view.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
  });
  view.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    if (tap && Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 5)
      tap = undefined;
    const other = [...fingers.values()].find((f) => f !== last);
    if (other) {
      const distance = (f: PointerEvent) =>
        Math.hypot(f.clientX - other.clientX, f.clientY - other.clientY);
      size.valueAsNumber *= distance(e) / Math.max(1, distance(last));
    } else {
      const { width, height } = bounds();
      if (!width || !height) return;
      x += (e.clientX - last.clientX) / width;
      y += (e.clientY - last.clientY) / height;
    }
    fingers.set(e.pointerId, e);
    draw();
  });
  // A tap or arrow keys can place the painting without dragging it.
  view.addEventListener("pointerup", (e) => {
    if (tap?.pointerId !== e.pointerId) return;
    const box = view.getBoundingClientRect();
    const { width, height } = bounds();
    if (!width || !height) return;
    x = 0.5 + (e.clientX - box.left - box.width / 2) / width;
    y = 0.5 + (e.clientY - box.top - box.height / 2) / height;
    draw();
  });
  view.addEventListener("lostpointercapture", (e) =>
    fingers.delete(e.pointerId),
  );
  view.addEventListener("keydown", (e) => {
    if (art.hidden) return;
    if (e.key === "ArrowLeft") x -= 0.02;
    else if (e.key === "ArrowRight") x += 0.02;
    else if (e.key === "ArrowUp") y -= 0.02;
    else if (e.key === "ArrowDown") y += 0.02;
    else return;
    e.preventDefault();
    draw();
  });
  size.addEventListener("input", draw);
  art.addEventListener("load", draw);
  const observer = new ResizeObserver(draw);
  return {
    start() {
      x = 0.5;
      y = 0.32;
      size.value = "40";
      observer.observe(view);
      draw();
    },
    stop() {
      tap = undefined;
      fingers.clear();
      observer.disconnect();
    },
  };
}

export function initWallCamera() {
  const option = document.getElementById("wall-option");
  if (!option || option.dataset.wired || !/android/i.test(navigator.userAgent))
    return;
  option.dataset.wired = "1";
  const dialog = $("wall-camera");
  const message = $("wall-message");
  const hint = message.textContent;
  const video = $("wall-feed");
  const file = $("wall-file");
  const still = $("wall-still");
  const art = $("wall-art");
  const size = $("wall-size");
  const view = $("wall-view");
  const placement = positionArt(view, art, still, size);
  const share = $("wall-share");
  const retry = $("wall-retry");
  let candidates: string[] = [];
  let fallback = "";
  const shareLabel = share.textContent;
  let native = canSharePreview();
  let generation = 0;
  let stream: MediaStream | undefined;
  let photo: string | undefined;
  function release() {
    generation++;
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    video.srcObject = null;
    video.hidden = still.hidden = art.hidden = true;
    size.disabled = true;
    share.hidden = retry.hidden = true;
    art.onload = art.onerror = null;
    art.removeAttribute("src");
    still.removeAttribute("src");
    if (photo) URL.revokeObjectURL(photo);
    photo = undefined;
    placement.stop();
  }
  function close() {
    release();
    if (dialog.open) dialog.close();
  }
  function open() {
    release();
    const original = document.querySelector(
      "#photo-wrap picture img, #de-photo-preview",
    );
    if (!(original instanceof HTMLImageElement)) return;
    fallback = original.src;
    const selected = original.currentSrc;
    candidates =
      selected && selected !== fallback ? [selected, fallback] : [fallback];
    art.alt = original.alt;
    delete dialog.dataset.error;
    message.textContent = dialog.dataset.loading ?? "";
    if (!dialog.open) dialog.showModal();
    return generation;
  }
  // The background is ready. Keep it while retrying just the painting.
  async function place(current: number, retrying = false) {
    retry.hidden = true;
    message.textContent = dialog.dataset.loading ?? "";
    // Firefox can decode the old failed request immediately after src
    // changes. Wait for the new image's own load event instead.
    let loaded = false;
    for (const src of retrying ? [retryUrl(fallback)] : candidates) {
      loaded = await new Promise<boolean>((resolve) => {
        art.onload = () => resolve(true);
        art.onerror = () => resolve(false);
        art.src = src;
      });
      if (current !== generation || !dialog.open) return;
      art.onload = art.onerror = null;
      if (loaded) break;
    }
    if (!loaded) {
      message.textContent = dialog.dataset.failed ?? "";
      retry.hidden = false;
      return;
    }
    message.textContent = hint;
    art.hidden = size.disabled = false;
    placement.start();
    share.textContent = native ? shareLabel : (share.dataset.save ?? "");
    share.disabled = false;
    share.hidden = false;
  }
  function unavailable(reason: "blocked" | "invalid") {
    release();
    dialog.dataset.error = reason;
    message.textContent = dialog.dataset[reason] ?? "";
  }

  retry.addEventListener("click", () => void place(generation, true));
  share.addEventListener("click", async () => {
    const current = generation;
    share.disabled = true;
    message.textContent = hint;
    try {
      const file = await capturePreview(view, still, video, art);
      if (current !== generation || !dialog.isConnected) return;
      if (native) {
        try {
          await navigator.share({ files: [file] });
        } catch (err) {
          if (
            current !== generation ||
            (err instanceof DOMException && err.name === "AbortError")
          )
            return;
          // Offer an explicit download instead of saving a private photo on cancel.
          native = false;
          share.textContent = share.dataset.save ?? "";
          message.textContent = share.dataset.failed ?? "";
        }
      } else savePreview(file);
    } catch {
      if (current === generation)
        message.textContent = share.dataset.failed ?? "";
    } finally {
      if (current === generation) share.disabled = false;
    }
  });

  $("wall-open").addEventListener("click", async () => {
    const current = open();
    if (current === undefined) return;
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      // A permission prompt can outlive a closed dialog or a new painting.
      if (
        current !== generation ||
        !dialog.open ||
        !dialog.isConnected ||
        document.hidden
      ) {
        feed.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = feed;
      feed.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (current === generation) unavailable("blocked");
      });
      video.hidden = false;
      video.srcObject = feed;
      await video.play();
      if (current === generation) void place(current);
    } catch {
      // Camera permission is optional. A wall photo works without it.
      if (current === generation) unavailable("blocked");
    }
  });
  const pick = () => {
    file.value = "";
    (dialog.open ? dialog : option).appendChild(file);
    file.click();
  };
  $("wall-pick").addEventListener("click", pick);
  $("wall-replace").addEventListener("click", pick);
  file.addEventListener("change", async () => {
    const picked = file.files?.[0];
    file.value = "";
    if (!picked || !dialog.isConnected) return;
    const current = open();
    if (current === undefined) return;
    photo = URL.createObjectURL(picked);
    still.src = photo;
    try {
      await still.decode();
      if (current !== generation) return;
      still.hidden = false;
      void place(current);
    } catch {
      if (current === generation) unavailable("invalid");
    }
  });
  $("wall-close").addEventListener("click", close);
  dialog.addEventListener("close", () => {
    if (!dialog.open) close();
  });
  const events = new AbortController();
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden && dialog.open && still.hidden) close();
    },
    { signal: events.signal },
  );
  window.addEventListener("pagehide", close, { signal: events.signal });
  document.addEventListener(
    "astro:before-swap",
    () => {
      events.abort();
      close();
    },
    { once: true },
  );
  option.hidden = false;
}
