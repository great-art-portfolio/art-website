import { armOutboxFlush } from "../lib/queue";

// A buyer may return to the gallery without reopening the painting.
// Load the spam check only when there is a saved inquiry to send.
armOutboxFlush(async (retry) => {
  const { ensureTurnstile, takeTurnstileToken } =
    await import("../lib/turnstile-widget");
  ensureTurnstile("#outbox-turnstile");
  return takeTurnstileToken("#outbox-turnstile", undefined, retry);
});

// Service worker: caches the gallery shell and artwork, and queues
// posts made offline.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Offline mode is unavailable. The site still works online.
    });
  });
}
// Install is opt-in. When the browser offers installation, a footer
// button appears that opens the browser's install dialog.
function syncInstallButton() {
  const ask = window.__deferredInstall;
  const btnEl = document.getElementById("install-app");
  const btn = btnEl instanceof HTMLButtonElement ? btnEl : null;
  if (btn !== null && ask !== null && ask !== undefined) {
    btn.hidden = false;
  }
}
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__deferredInstall = e;
  syncInstallButton();
});
document.addEventListener("astro:page-load", syncInstallButton);
document.addEventListener("click", (e) => {
  const tEl =
    e.target instanceof Element ? e.target.closest("#install-app") : null;
  const t = tEl instanceof HTMLElement ? tEl : null;
  const ask = window.__deferredInstall;
  if (
    t === null ||
    ask === null ||
    ask === undefined ||
    !("prompt" in ask) ||
    typeof ask.prompt !== "function"
  )
    return;
  window.__deferredInstall = null;
  t.hidden = true;
  ask.prompt();
});
