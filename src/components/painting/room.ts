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
  // Restore the exact fullscreen button the painting started with.
  const attributes = ["role", "tabindex", "title", "aria-label"].map(
    (name) => ({ name, value: photo.getAttribute(name) }),
  );
  const close = document.getElementById("room-close");
  close?.addEventListener("click", (event) => {
    event.stopPropagation();
    // The button stays visible during the fade. A second tap must not reopen it.
    if (photo.classList.contains("in-room")) toggle.click();
    photo.focus({ preventScroll: true });
  });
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
              // Firefox can still decode the failed request on this element
              // immediately after changing src. Decode the retry separately.
              const replacement = new Image();
              replacement.src = retry.href;
              await replacement.decode();
              if (!active || !img.isConnected) return;
              img.removeAttribute("srcset");
              img.src = replacement.src;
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
  const showRoom = (inRoom: boolean) => {
    photo.classList.toggle("in-room", inRoom);
    for (const { name, value } of attributes) {
      if (inRoom || value === null) photo.removeAttribute(name);
      else photo.setAttribute(name, value);
    }
    room.setAttribute("aria-hidden", String(!inRoom));
    toggle.setAttribute("aria-pressed", String(inRoom));
    if (options) options.hidden = !inRoom;
    toggle.textContent =
      (inRoom ? toggle.dataset.hide : toggle.dataset.show) ?? "";
    // On a phone the photo can be scrolled off; bring the swap into view.
    photo.scrollIntoView({ block: "nearest" });
  };
  const open = async () => {
    if (error) error.hidden = true;
    // Keep keyboard focus during decoding. A real disabled button loses it.
    toggle.disabled = false;
    toggle.setAttribute("aria-disabled", "true");
    toggle.setAttribute("aria-busy", "true");
    const loaded = await ready();
    if (!toggle.isConnected) return;
    toggle.removeAttribute("aria-disabled");
    toggle.removeAttribute("aria-busy");
    if (!loaded) {
      if (error) error.hidden = false;
      return;
    }
    if (document.querySelector("#lightbox[open]")) return;
    showRoom(true);
    if (document.activeElement === toggle)
      close?.focus({ preventScroll: true });
  };
  toggle.addEventListener("click", () => {
    if (toggle.hasAttribute("aria-busy")) return;
    if (photo.classList.contains("in-room")) showRoom(false);
    else void open();
  });
  if (toggle.dataset.pending) {
    delete toggle.dataset.pending;
    void open();
  }
}
