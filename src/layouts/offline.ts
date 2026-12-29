import { armOutboxFlush } from "../lib/queue";
import { ensureTurnstile, takeTurnstileToken } from "../lib/turnstile-widget";

// A buyer may return to the gallery without reopening the painting.
// Load the spam check only when there is a saved inquiry to send.
armOutboxFlush((retry) => {
  ensureTurnstile("#outbox-turnstile");
  return takeTurnstileToken("#outbox-turnstile", undefined, retry);
});

// On a first visit the worker missed the navigation and the downloads
// that preceded installation. Reuse the browser's own copies of just the
// page and the built files it actually loaded, including its selected photos.
function keepFirstVisit() {
  const url = new URL(location.href);
  if (
    url.searchParams.has("token") ||
    !/^\/(?:[a-z]{2}\/?)?(?:paintings\/[a-z0-9-]+|privacy|credits)?$/.test(
      url.pathname,
    )
  )
    return;
  const urls = new Set<string>();
  if (url.pathname !== "/") urls.add(url.pathname);
  // The worker pins the English home. Keep the gallery the printed
  // label's visitor will actually return to, in their language.
  const home = document.querySelector<HTMLAnchorElement>("#signature");
  if (home && /^\/[a-z]{2}$/.test(home.pathname)) urls.add(home.pathname);
  for (const entry of performance.getEntriesByType("resource")) {
    const file = new URL(entry.name);
    if (
      file.origin === location.origin &&
      file.pathname.startsWith("/_astro/") &&
      !file.search
    )
      urls.add(file.href);
  }
  for (const file of urls) {
    void fetch(file, { cache: "force-cache" }).catch(() => {
      // The connection may already be gone. A later visit can cache it.
    });
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      keepFirstVisit,
      { once: true },
    );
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
