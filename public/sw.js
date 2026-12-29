/* Gallery service worker: offline shell, cached artwork, and outbox replay.
 * Bump the cache version whenever behavior changes.
 */
const VERSION = "gallery-v12";
// Filled in from the built homepage by astro.config.mjs.
const GALLERY_CODE = [];
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const CODE_CACHE = `${VERSION}-code`;
const IMAGE_CACHE = `${VERSION}-images`;
const PRECACHE = ["/", "/offline", "/manifest.webmanifest", "/favicon.png"];
const IMAGE_LIMIT = 60;
const CODE_LIMIT = 60;
const PAGE_LIMIT = 40;
// Stylesheets, scripts and fonts: few, and an offline page needs them, so
// they never compete with artwork for room.
const CODE_FILE = /\.(css|js|mjs|woff2?)$/;
const publicPage = (path) =>
  /^\/(?:[a-z]{2}\/?)?$/.test(path) ||
  /^\/(?:[a-z]{2}\/)?(?:paintings\/[a-z0-9-]+|privacy|credits)$/.test(path);

// The first QR scan can predate worker installation. Look up the printed
// label on a saved painting only when offline. Never pin an old redirect
// to a title that might later belong to a different painting.
async function offlineLabel(cache, path) {
  const label = /^(\/[a-z]{2})?(\/q\/[a-f0-9]{16})$/.exec(path);
  if (!label) return;
  const prefix = (label[1] ?? "") + "/paintings/";
  for (const key of (await cache.keys()).reverse()) {
    if (!new URL(key.url).pathname.startsWith(prefix)) continue;
    const page = await cache.match(key);
    if (page && (await page.text()).includes(`data-label-path="${label[2]}"`))
      return Response.redirect(key.url, 302);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)),
      caches.open(CODE_CACHE).then((cache) => cache.addAll(GALLERY_CODE)),
    ]).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !k.startsWith(VERSION))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Drops the oldest entries until the cache is back under its limit. */
async function trim(name, limit) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - limit)))
    await cache.delete(key);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // POSTs are queued client-side.
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Don't cache the studio, API, tokenized URLs, or email action pages.
  if (
    url.pathname === "/admin" ||
    url.pathname.startsWith("/admin/") ||
    url.pathname.startsWith("/api/") ||
    /(^|\/[a-z]{2})\/email\//.test(url.pathname) ||
    url.searchParams.has("token")
  )
    return;

  // Built _astro/ assets such as artwork are cache-first, so the gallery
  // works with a weak signal.
  if (url.pathname.startsWith("/_astro/")) {
    const code = CODE_FILE.test(url.pathname);
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((res) => {
            // Never keep an error page in place of the real file.
            if (!res.ok) return res;
            const copy = res.clone();
            event.waitUntil(
              caches
                .open(code ? CODE_CACHE : IMAGE_CACHE)
                .then((cache) => cache.put(request, copy))
                .then(() =>
                  trim(
                    code ? CODE_CACHE : IMAGE_CACHE,
                    code ? CODE_LIMIT : IMAGE_LIMIT,
                  ),
                ),
            );
            return res;
          }),
      ),
    );
    return;
  }

  // Astro also fetches gallery and painting pages during in-site navigation.
  // Keep one copy per public page, including visits through tagged links.
  const artPage = publicPage(url.pathname);
  if (request.mode === "navigate" || (artPage && request.destination === "")) {
    // Refresh the pinned homepage in place. A second copy in PAGE_CACHE
    // could be shadowed by the install copy or evicted after 40 visits.
    const pinned = PRECACHE.includes(url.pathname);
    const name = pinned ? STATIC_CACHE : PAGE_CACHE;
    const key = artPage || pinned ? url.pathname : request;
    event.respondWith(
      fetch(request)
        .then((res) => {
          // A confirmed removal supersedes the last successful visit.
          // Temporary server errors leave the offline copy usable.
          if (res.status === 404 || res.status === 410) {
            event.waitUntil(
              caches.open(name).then((cache) => cache.delete(key)),
            );
            return res;
          }
          if (!res.ok) return res;
          const copy = res.clone();
          event.waitUntil(
            caches.open(name).then(async (cache) => {
              await cache.put(key, copy);
              if (!pinned) await trim(name, PAGE_LIMIT);
            }),
          );
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(name);
          return (
            (await cache.match(key)) ??
            (await offlineLabel(cache, url.pathname)) ??
            caches.match("/offline")
          );
        }),
    );
  }
});

// Background Sync replays queued POSTs (views, inquiries) from IndexedDB.
function openOutbox() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("gallery-outbox", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("posts", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Notes older than this are dropped unsent; match src/lib/queue.ts. */
const OUTBOX_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

async function replayOutbox() {
  let db;
  try {
    db = await openOutbox();
  } catch {
    return;
  }
  try {
    const posts = await new Promise((resolve, reject) => {
      const tx = db.transaction("posts", "readonly");
      const req = tx.objectStore("posts").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const waiting = new Set();
    for (const post of posts.sort((a, b) => a.ts - b.ts)) {
      if (post.notice) continue;
      if (post.thread && waiting.has(post.thread)) continue;
      let sent = false;
      const stale =
        typeof post?.ts === "number" &&
        Date.now() - post.ts > OUTBOX_MAX_AGE_MS;
      if (
        !stale &&
        typeof post?.path === "string" &&
        post.path.startsWith("/api/")
      ) {
        try {
          const res = await fetch(post.path, {
            method: "POST",
            redirect: "error",
            headers: { "Content-Type": "application/json" },
            body: post.body,
          });
          // Match delivered() in src/lib/queue.ts. Only the API's receipt
          // lets us remove a saved inquiry, including a duplicate delivery.
          sent = res.ok;
          if (sent && post.path === "/api/inquiries") {
            const receipt =
              res.status === 201 && (await res.json().catch(() => null));
            sent = receipt?.ok === true;
          }
          // An expired token, a temporary refusal or an uncertain receipt
          // also holds back follow-ups about this painting.
          if (!sent && (res.ok || [403, 408, 425, 429].includes(res.status))) {
            if (post.thread) waiting.add(post.thread);
            continue;
          } else if (!sent && !(res.status >= 400 && res.status < 500)) {
            break;
          }
        } catch {
          break; // Still offline.
        }
      }
      // A failed background send may have no open page to notify. Discard
      // the contents, keeping just a receipt for the next gallery visit.
      const notice = !sent && post.path === "/api/inquiries";
      await new Promise((resolve, reject) => {
        const tx = db.transaction("posts", "readwrite");
        const store = tx.objectStore("posts");
        if (notice)
          store.put({
            id: post.id,
            path: post.path,
            ts: 0,
            body: "",
            notice: stale ? "expired" : "rejected",
          });
        else store.delete(post.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      if (post.path === "/api/inquiries") {
        try {
          const channel = new BroadcastChannel("gallery-inquiry-delivery");
          channel.postMessage({ id: post.id, sent, notice });
          channel.close();
        } catch {
          // Background receipts are optional on browsers without channels.
        }
      }
    }
  } finally {
    db.close();
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "gallery-outbox") event.waitUntil(replayOutbox());
});
