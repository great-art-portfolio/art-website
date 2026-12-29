/* Gallery service worker: offline shell, cached artwork, and outbox replay.
 * Bump the cache version whenever behavior changes.
 */
const VERSION = "gallery-v10";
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

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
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
  const artPage =
    /^\/(?:[a-z]{2}\/?)?$/.test(url.pathname) ||
    /^\/(?:[a-z]{2}\/)?paintings\/[a-z0-9-]+$/.test(url.pathname);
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
          const page = await (await caches.open(name)).match(key);
          return page ?? caches.match("/offline");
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
    for (const post of posts) {
      if (post.notice) continue;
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
          if (res.ok && post.path === "/api/inquiries") {
            if (res.status !== 201) continue;
            const receipt = await res.json().catch(() => null);
            if (receipt?.ok !== true) continue;
          }
          sent = res.ok;
          // Like the page outbox, keep temporary refusals for another try.
          if ([408, 425, 429].includes(res.status)) continue;
          if (res.status === 403) {
            // Failed spam check: the saved token expired. Keep the note; the
            // next painting page visit resends it with a fresh token.
            continue;
          } else if (!res.ok && res.status >= 400 && res.status < 500) {
            // Rejected by the server. Drop it so it isn't retried.
          } else if (!res.ok) {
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
