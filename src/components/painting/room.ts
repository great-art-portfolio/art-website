/** "See it in a room" on the size line swaps the photo for the
 * painting in the room render, and back. */
export function initRoom() {
  const toggle = document.getElementById("room-toggle");
  const photo = document.getElementById("photo-wrap");
  const room = document.getElementById("room-view");
  const options = document.getElementById("room-options");
  if (!(toggle instanceof HTMLButtonElement) || photo === null || room === null)
    return;
  if (toggle.dataset.wired === "1") return;
  toggle.dataset.wired = "1";
  // The size line can be below the fold while comparing on a phone.
  document.getElementById("room-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggle.click();
    photo.focus({ preventScroll: true });
  });
  photo.dataset.origTitle = photo.getAttribute("title") ?? "";
  photo.dataset.origAriaLabel = photo.getAttribute("aria-label") ?? "";
  // Start the low-priority room images together at idle, even if the
  // main painting is still downloading. An earlier tap starts them too.
  const pictures = Array.from(room.querySelectorAll("img"));
  const preload = () => {
    for (const img of pictures) img.loading = "eager";
  };
  // Without requestIdleCallback (older Safari), a plain delay.
  if (typeof window.requestIdleCallback === "function")
    window.requestIdleCallback(preload, { timeout: 3000 });
  else setTimeout(preload, 1500);
  const error = document.getElementById("room-error");
  const ready = async () => {
    preload();
    let timeout = 0;
    let active = true;
    try {
      await Promise.race([
        Promise.all(
          pictures.map(async (img) => {
            try {
              await img.decode();
            } catch {
              // WebKit can reuse the failed request even after reconnecting.
              // Retry the candidate it picked, with a fresh URL only on failure.
              if (!active || !img.isConnected) return;
              const retry = new URL(img.currentSrc || img.src);
              retry.searchParams.set("retry", String(Date.now()));
              img.removeAttribute("srcset");
              img.src = retry.href;
              await img.decode();
            }
          }),
        ),
        new Promise((_, reject) => {
          timeout = window.setTimeout(
            () => reject(new Error("Room loading timed out")),
            10000,
          );
        }),
      ]);
      return true;
    } catch (err) {
      if (toggle.isConnected)
        void import("../../lib/report").then(({ reportError }) =>
          reportError("room.load_failed", err),
        );
      return false;
    } finally {
      active = false;
      window.clearTimeout(timeout);
    }
  };
  toggle.addEventListener("click", async () => {
    if (toggle.disabled) return;
    const inRoom = !photo.classList.contains("in-room");
    if (inRoom) {
      if (error) error.hidden = true;
      toggle.disabled = true;
      toggle.setAttribute("aria-busy", "true");
      const loaded = await ready();
      toggle.disabled = false;
      toggle.removeAttribute("aria-busy");
      if (!loaded) {
        if (error && toggle.isConnected) error.hidden = false;
        return;
      }
    }
    // The next painting may already have replaced this one.
    if (!toggle.isConnected) return;
    photo.classList.toggle("in-room", inRoom);
    if (inRoom) {
      photo.removeAttribute("role");
      photo.removeAttribute("tabindex");
      photo.removeAttribute("title");
      photo.removeAttribute("aria-label");
    } else {
      photo.setAttribute("role", "button");
      photo.setAttribute("tabindex", "0");
      if ((photo.dataset.origTitle ?? "") !== "") {
        photo.setAttribute("title", photo.dataset.origTitle ?? "");
      }
      if ((photo.dataset.origAriaLabel ?? "") !== "") {
        photo.setAttribute("aria-label", photo.dataset.origAriaLabel ?? "");
      }
    }
    room.setAttribute("aria-hidden", String(!inRoom));
    toggle.setAttribute("aria-pressed", String(inRoom));
    if (options !== null) options.hidden = !inRoom;
    toggle.textContent =
      (inRoom ? toggle.dataset.hide : toggle.dataset.show) ?? "";
    // On a phone the photo can be scrolled off; bring the swap into view.
    photo.scrollIntoView({ block: "nearest" });
  });
  if (toggle.dataset.pending) {
    delete toggle.dataset.pending;
    toggle.disabled = false;
    toggle.click();
  }
}
