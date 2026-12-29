/** The dialog owns focus and Escape even when the browser doesn't offer
 * fullscreen. A dialog itself can't enter fullscreen, so request it on the
 * stage inside. Keep every listener on this painting's elements. */
export function initLightbox() {
  const wrap = document.getElementById("photo-wrap");
  const box = document.getElementById("lightbox");
  const stage = document.getElementById("lightbox-stage");
  const full = document.getElementById("lightbox-img");
  const photo = wrap?.querySelector("img");
  if (
    !wrap ||
    !(box instanceof HTMLDialogElement) ||
    !stage ||
    !(full instanceof HTMLImageElement) ||
    !photo ||
    wrap.dataset.wired
  )
    return;
  wrap.dataset.wired = "1";
  const original = full.dataset.original ?? "";
  const pixels = full.dataset.pixels ?? "";
  let trigger = wrap;
  let entered = false;
  const finishClose = async () => {
    // The close event is queued. Space may already have reopened the dialog.
    if (box.open) return;
    entered = false;
    if (document.fullscreenElement === stage)
      await document.exitFullscreen().catch(() => {
        // The browser may already be handling Escape.
      });
    if (!box.open && trigger.isConnected) trigger.focus();
  };
  stage.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement === stage) {
      // A quick close can beat the browser's request.
      if (!box.open) return void finishClose();
      entered = true;
    } else if (entered) {
      box.close();
    }
  });
  box.addEventListener("click", () => box.close());
  box.addEventListener("close", finishClose);

  const open = (from = wrap) => {
    if (wrap.classList.contains("in-room") || box.open) return;
    trigger = from;
    full.dataset.original = trigger.dataset.original ?? original;
    full.dataset.pixels = trigger.dataset.pixels ?? pixels;
    full.src = trigger.dataset.view ?? (photo.currentSrc || photo.src);
    full.alt = trigger.querySelector("img")?.alt ?? photo.alt;
    box.showModal();
    stage.focus();
    // The code and the larger image stay off the initial load. A failed
    // import still leaves the ordinary fullscreen photo usable.
    if (full.dataset.original) {
      void import("../../lib/painting-zoom")
        .then(({ wireZoom }) => wireZoom(box, full))
        .catch(() => {});
    }
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      void stage.requestFullscreen().catch(() => {
        // The dialog already fills the viewport if the browser declines.
      });
    }
  };
  wrap.addEventListener("click", () => open());
  wrap.addEventListener("keydown", (e) => {
    if (e.target !== wrap || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    open();
  });
  // Leave space for close-ups and load them after the main painting.
  const thumbs =
    document.querySelectorAll<HTMLImageElement>("#detail-strip img");
  const reveal = () => {
    for (const thumb of thumbs)
      if (thumb.isConnected && thumb.dataset.thumb)
        thumb.src = thumb.dataset.thumb;
  };
  if (photo.complete) reveal();
  else if (thumbs.length) {
    photo.addEventListener("load", reveal, { once: true });
    photo.addEventListener("error", reveal, { once: true });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "#detail-strip button",
  ))
    button.addEventListener("click", () => open(button));
}
