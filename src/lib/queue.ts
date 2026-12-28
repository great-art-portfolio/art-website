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

async function enqueue(path: string, body: string, id: string): Promise<void> {
  const db = await openDb();
  const post: QueuedPost = {
    id,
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

// Match public/sw.js. A timeout or a busy server is not a rejection.
function rejected(status: number): boolean {
  return status >= 400 && status < 500 && ![408, 425, 429].includes(status);
}

// A dropped request need not produce an offline/online event. Give a
// saved inquiry three further chances in this page, even without SyncManager.
let connectionRetries = 0;
function retryPending(res?: Response): void {
  if (retryTimer !== undefined || (res && rejected(res.status))) return;
  if (!res) {
    if (!navigator.onLine || connectionRetries >= 3) return;
    connectionRetries++;
  }
  const header = res?.headers.get("Retry-After") ?? null;
  const seconds =
    header === null
      ? 60
      : /^\d+$/.test(header)
        ? Number(header)
        : (Date.parse(header) - Date.now()) / 1000;
  const delay = Number.isFinite(seconds) ? Math.max(5, seconds) : 60;
  retryTimer = window.setTimeout(
    () => {
      retryTimer = undefined;
      if (flushing) retryPending(res);
      else flushOnPublicPage?.();
    },
    Math.min((delay + 1) * 1000, 2147483647),
  );
}

// A background sync or a different tab may be the one that delivered it.
// Send only the random queue id and outcome, never the buyer's details.
let receipts: BroadcastChannel | undefined;
let pendingIds = new Set<string>();
function receipt(value: unknown): void {
  if (
    !value ||
    typeof value !== "object" ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !("sent" in value) ||
    typeof value.sent !== "boolean"
  )
    return;
  const tracked = pendingIds.delete(value.id);
  const pending = document.getElementById("outbox-pending");
  if (pending && !pendingIds.size) pending.hidden = true;
  const formStatus = document.getElementById("inquiry-status");
  const result = document.getElementById("outbox-result");
  if (!result) return;
  const message =
    (value.sent ? result.dataset.sent : result.dataset.failed) ?? "";
  if (formStatus && formStatus.dataset.queued === value.id) {
    delete formStatus.dataset.queued;
    if (value.sent && !formStatus.dataset.edited)
      formStatus.dataset.delivered = "1";
    formStatus.textContent = value.sent
      ? (formStatus.dataset.edited ?? message)
      : message;
    delete formStatus.dataset.edited;
  } else if (tracked) {
    result.textContent = message;
    result.hidden = false;
  }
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
    pendingIds = new Set(
      posts
        .filter(
          (p) => p.path === "/api/inquiries" && Date.now() - p.ts <= MAX_AGE_MS,
        )
        .map((p) => p.id),
    );
    if (pending) pending.hidden = pendingIds.size === 0;
    const drop = async (
      { id, path }: QueuedPost,
      sent: boolean,
    ): Promise<void> => {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      if (path === "/api/inquiries") {
        receipt({ id, sent });
        receipts?.postMessage({ id, sent });
      }
    };
    for (const post of posts) {
      if (Date.now() - post.ts > MAX_AGE_MS) {
        await drop(post, false);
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
        if (rejected(res.status)) {
          // A permanent rejection must also update the visible message.
          await drop(post, false);
          continue;
        }
        if (!res.ok) {
          retryPending(res);
          continue; // Server error. Keep it for a later retry.
        }
      } catch {
        // A failed view count can precede a queued inquiry.
        if (pendingIds.size) retryPending();
        break;
      }
      await drop(post, true);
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
  id = crypto.randomUUID(),
): Promise<"sent" | "queued" | "check" | "rejected" | "failed"> {
  const body = JSON.stringify(payload);
  let dropped = false;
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
    if (rejected(res.status)) return "rejected";
  } catch {
    dropped = true;
  }
  // The server failed or the network did: keep it to retry, if the browser
  // lets us. Private mode and blocked storage don't, and then the buyer
  // must hear it didn't go, not "saved".
  try {
    await enqueue(path, body, id);
    if (dropped && path === "/api/inquiries") {
      connectionRetries = 0;
      retryPending();
    }
    return "queued";
  } catch {
    return "failed";
  }
}

export function armOutboxFlush(freshToken: () => Promise<string>): void {
  if (flushOnPublicPage) return;
  try {
    receipts = new BroadcastChannel("gallery-inquiry-delivery");
    receipts.onmessage = (event) => receipt(event.data);
  } catch {
    // Storage restrictions may limit delivery feedback to the sending page.
  }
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
    connectionRetries = 0;
    flush();
  };
  window.addEventListener("online", () => {
    connectionRetries = 0;
    flush();
  });
  document.addEventListener("astro:page-load", visit);
  visit();
}
