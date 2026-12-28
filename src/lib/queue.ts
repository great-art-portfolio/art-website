/**
 * Offline POST outbox for view counts and buyer inquiries. Tries the
 * network first, then falls back to IndexedDB plus Background Sync, which
 * the service worker replays. Browsers without SyncManager flush on
 * `online` and on page load.
 */

const DB_NAME = "gallery-outbox";
const STORE = "posts";
const SYNC_TAG = "gallery-outbox";

interface QueuedPost {
  id: string;
  path: string;
  body: string;
  ts: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function enqueue(path: string, body: string): Promise<void> {
  const db = await openDb();
  const post: QueuedPost = {
    id: crypto.randomUUID(),
    path,
    body,
    ts: Date.now(),
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).add(post);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
  // The note is saved once IndexedDB commits. A blocked service worker
  // can leave ready pending forever, so don't hold up the confirmation.
  void requestBackgroundSync();
}

async function requestBackgroundSync(): Promise<void> {
  try {
    const reg = (await navigator.serviceWorker
      .ready) as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    await reg.sync?.register(SYNC_TAG);
  } catch {
    // Background Sync is unsupported. flushOutbox on `online` covers it.
  }
}

let flushing = false;
let flushOnPublicPage: (() => void) | undefined;
let retryTimer: number | undefined;

// Another tab may still be sending this note. Recheck after the server's
// one-minute claim expires, even if the buyer stays on the same page.
function retryPending(res: Response): void {
  if (
    res.status !== 503 ||
    res.headers.get("Retry-After") !== "60" ||
    retryTimer !== undefined
  )
    return;
  retryTimer = window.setTimeout(() => {
    retryTimer = undefined;
    flushOnPublicPage?.();
  }, 61_000);
}

/** Notes older than this are dropped unsent; the moment has passed. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** 403 is the failed spam check. The note is a real person's, so it is kept
 * for a resend with a fresh token instead of dropped like bad input. */
const SPAM_CHECK = 403;

/** Swaps in a fresh spam-check token, since the saved one expires within
 * minutes. Bodies that aren't JSON objects pass through unchanged. */
function withToken(body: string, token: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed === null || typeof parsed !== "object") return body;
    return JSON.stringify({ ...parsed, turnstileToken: token });
  } catch {
    return body;
  }
}

/** Replays saved posts. freshToken, when given, supplies a new spam-check
 * token for each saved inquiry. */
export async function flushOutbox(
  freshToken?: () => Promise<string>,
): Promise<void> {
  // Concurrent flushes would send the same post twice.
  if (flushing) return;
  flushing = true;
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch {
    flushing = false;
    return;
  }
  try {
    const posts: QueuedPost[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result as QueuedPost[]);
      req.onerror = () => reject(req.error);
    });
    const pending = document.getElementById("outbox-pending");
    const inquiries = new Set(
      posts
        .filter(
          (p) => p.path === "/api/inquiries" && Date.now() - p.ts <= MAX_AGE_MS,
        )
        .map((p) => p.id),
    );
    if (pending) pending.hidden = inquiries.size === 0;
    const drop = async (id: string): Promise<void> => {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      inquiries.delete(id);
      if (pending && !inquiries.size) pending.hidden = true;
    };
    for (const post of posts) {
      if (Date.now() - post.ts > MAX_AGE_MS) {
        await drop(post.id);
        continue;
      }
      try {
        const body =
          freshToken !== undefined && post.path === "/api/inquiries"
            ? withToken(post.body, await freshToken())
            : post.body;
        const res = await fetch(post.path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (res.status === SPAM_CHECK) continue; // Keep for a fresh token.
        if (res.status >= 400 && res.status < 500) {
          // Rejected by the server, such as bad input or an expired spam
          // check. Retrying won't help.
          await drop(post.id);
          continue;
        }
        if (!res.ok) {
          retryPending(res);
          continue; // Server error. Keep it for a later retry.
        }
      } catch {
        break; // Still offline. Try again next time.
      }
      await drop(post.id);
    }
  } finally {
    db.close();
    flushing = false;
  }
}

/** POSTs JSON, queuing it when offline. Doesn't throw. */
export async function queuePost(
  path: string,
  payload: unknown,
): Promise<"sent" | "queued" | "check" | "rejected" | "failed"> {
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (res.ok) return "sent";
    retryPending(res);
    // The spam check wasn't finished. Not queued: the visitor is here and
    // can finish it.
    if (res.status === SPAM_CHECK) return "check";
    // Other 4xx means the server rejected it, such as bad input or a sold
    // painting, so don't queue it.
    if (res.status >= 400 && res.status < 500) return "rejected";
  } catch {
    // Offline, or the request failed on the way: keep it, below.
  }
  // The server failed or the network did: keep it to retry, if the browser
  // lets us. Private mode and blocked storage don't, and then the buyer
  // must hear it didn't go, not "saved".
  try {
    await enqueue(path, body);
    return "queued";
  } catch {
    return "failed";
  }
}

export function armOutboxFlush(freshToken: () => Promise<string>): void {
  if (flushOnPublicPage) return;
  let previous: HTMLElement | null = null;
  const flush = (): void => {
    if (document.getElementById("outbox-turnstile") !== null)
      void flushOutbox(freshToken);
  };
  flushOnPublicPage = flush;
  const visit = (): void => {
    const mount = document.getElementById("outbox-turnstile");
    if (mount === previous) return;
    previous = mount;
    flush();
  };
  window.addEventListener("online", flush);
  document.addEventListener("astro:page-load", visit);
  visit();
}
