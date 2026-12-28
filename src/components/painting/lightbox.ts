// The browser-fullscreen request from the last open, while it's still
// settling. Closing waits for it, or a quick Escape would leave the page
// in fullscreen around a hidden view.
let fullscreenRequest = Promise.resolve();

// Closes the fullscreen view and puts focus back on the photo, so a
// keyboard user carries on from there. Leaving browser fullscreen moves
// focus to the page once it ends, so in fullscreen the focus waits for
// that to finish.
function closeLightbox() {
  const box = document.getElementById("lightbox");
  if (box instanceof HTMLDialogElement && box.open) box.close();
}

// Runs when the fullscreen dialog closes, however it closed (Escape, the
// ✕, a tap, or leaving browser fullscreen).
function afterLightboxClose() {
  const photo = document.getElementById(
    document.getElementById("lightbox")?.dataset.trigger || "photo-wrap",
  );
  // The page can stay unfocusable for a while after fullscreen ends (a
  // slow machine takes many frames), so keep trying for about a second,
  // and clear any pending focus restore once focused or leaving the page.
  const focusPhoto = () => {
    if (!photo?.isConnected) return true;
    photo.focus();
    return document.activeElement === photo;
  };
  let onWinFocus = () => {};
  const clearWinFocus = () => window.removeEventListener("focus", onWinFocus);
  onWinFocus = () => {
    clearWinFocus();
    if (document.contains(document.getElementById("photo-wrap"))) focusPhoto();
  };
  const back = (tries = 60) => {
    requestAnimationFrame(() => {
      if (focusPhoto()) clearWinFocus();
      else if (tries > 0) back(tries - 1);
    });
  };
  document.addEventListener("astro:before-swap", clearWinFocus, {
    once: true,
  });
  void fullscreenRequest.then(() => {
    if (document.fullscreenElement !== null) {
      document.addEventListener(
        "fullscreenchange",
        () => {
          if (!document.hasFocus()) {
            window.addEventListener("focus", onWinFocus, { once: true });
          }
          back();
        },
        { once: true },
      );
      document.exitFullscreen().catch(() => back());
    } else {
      if (!document.hasFocus()) {
        window.addEventListener("focus", onWinFocus, { once: true });
      }
      back();
    }
  });
}

export function initLightbox() {
  // Tapping the photo opens it fullscreen. Document listeners register
  // once per session and look up targets on each event.
  if (window.__detailDocWired !== true) {
    window.__detailDocWired = true;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeLightbox();
    });
    // Escape in browser fullscreen ends fullscreen without a keydown.
    document.addEventListener("fullscreenchange", () => {
      if (document.fullscreenElement === null) closeLightbox();
    });
  }

  const wrapEl = document.getElementById("photo-wrap");
  const wrap = wrapEl instanceof HTMLElement ? wrapEl : null;
  const box = document.getElementById("lightbox");
  const fullEl = document.getElementById("lightbox-img");
  const full = fullEl instanceof HTMLImageElement ? fullEl : null;
  const photo = wrap !== null ? wrap.querySelector("img") : null;
  if (
    wrap !== null &&
    box !== null &&
    full !== null &&
    photo != null &&
    wrap.dataset.wired !== "1"
  ) {
    wrap.dataset.wired = "1";
    const original = full.dataset.original ?? "";
    const pixels = full.dataset.pixels ?? "";
    const open = (trigger = wrap) => {
      if (wrap.classList.contains("in-room")) return;
      box.dataset.trigger = trigger.id;
      full.dataset.original = trigger.dataset.original ?? original;
      full.dataset.pixels = trigger.dataset.pixels ?? pixels;
      full.src = trigger.dataset.view ?? (photo.currentSrc || photo.src);
      full.alt = trigger.querySelector("img")?.alt ?? photo.alt;
      // A modal dialog keeps keyboard focus inside it; Tab reaches the ✕.
      if (box instanceof HTMLDialogElement && !box.open) box.showModal();
      box.focus();
      // The code and the larger image stay off the initial load. A failed
      // import still leaves the ordinary fullscreen photo usable.
      if (box instanceof HTMLDialogElement && full.dataset.original) {
        void import("../../lib/painting-zoom")
          .then(({ wireZoom }) => wireZoom(box, full))
          .catch(() => {});
      }
      if (
        typeof box.requestFullscreen === "function" &&
        document.fullscreenEnabled
      ) {
        fullscreenRequest = box.requestFullscreen().catch(() => undefined);
      }
    };
    wrap.addEventListener("click", () => open());
    // Low priority alone still lets close-ups compete with the main
    // painting. Leave their space reserved and release them together.
    const thumbs = document.querySelectorAll("#detail-strip img");
    if (thumbs.length) {
      const reveal = () => {
        for (const thumb of thumbs) {
          if (
            thumb instanceof HTMLImageElement &&
            thumb.isConnected &&
            thumb.dataset.thumb
          ) {
            thumb.src = thumb.dataset.thumb;
          }
        }
      };
      if (photo.complete) reveal();
      else {
        photo.addEventListener("load", reveal, { once: true });
        photo.addEventListener("error", reveal, { once: true });
      }
    }
    for (const button of document.querySelectorAll("#detail-strip button")) {
      if (button instanceof HTMLButtonElement)
        button.addEventListener("click", () => open(button));
    }
    // Enter or Space opens it from the keyboard, like a button.
    wrap.addEventListener("keydown", (e) => {
      if (e.target !== wrap) return;
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      open();
    });
    box.addEventListener("click", closeLightbox);
    box.addEventListener("close", afterLightboxClose);
  }
}
