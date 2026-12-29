/**
 * Offline POST outbox for view counts and buyer inquiries. Tries the
 * network first, then falls back to IndexedDB plus Background Sync, which
 * the service worker replays. Browsers without SyncManager flush on
 * `online` and on page load.
 */

import { readReceipt } from "./receipt";

const DB_NAME = "gallery-outbox";
const STORE = "posts";
const SYNC_TAG = "gallery-outbox";

interface QueuedPost {
  id: string;
  path: string;
  /** Keep follow-up notes about a work behind its pending delivery. */
  thread?: string;
  body: string;
  ts: number;
  /** The worker can finish with no open tab. A failure notice has no buyer data. */
  notice?: "expired" | "rejected";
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

async function enqueue(
  path: string,
  body: string,
  id: string,
  thread: string,
): Promise<void> {
  const db = await openDb();
  const post: QueuedPost = {
    id,
    path,
    thread,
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
let flushRequested = false;
let flushOnPublicPage: (() => void) | undefined;
let retryTimer: number | undefined;

// Match public/sw.js. A timeout or a busy server is not a rejection.
function rejected(status: number): boolean {
  return status >= 400 && status < 500 && ![408, 425, 429].includes(status);
}

// A dropped request, unverified reply or failed spam check need not
// produce an online event. Give them three further chances on this page.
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
function receipt(value: unknown, local = false): void {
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
  const expired = "expired" in value && value.expired === true;
  const message =
    (value.sent
      ? result.dataset.sent
      : expired
        ? result.dataset.expired
        : result.dataset.failed) ?? "";
  if (formStatus && formStatus.dataset.queued === value.id) {
    delete formStatus.dataset.queued;
    if (value.sent && !formStatus.dataset.edited)
      formStatus.dataset.delivered = "1";
    formStatus.textContent = value.sent
      ? (formStatus.dataset.edited ?? message)
      : message;
    delete formStatus.dataset.edited;
  } else if (tracked || local) {
    // Every outcome can arrive in either order or from a different tab.
    // Never replace a failure with an unrelated success.
    if (value.sent && result.hasAttribute("data-warning")) return;
    if (!value.sent) {
      if (expired) result.dataset.hasExpired = "1";
      else result.dataset.hasFailed = "1";
    }
    const warnings = [
      result.dataset.hasFailed && result.dataset.failed,
      result.dataset.hasExpired && result.dataset.expired,
    ].filter(Boolean);
    const text = result.querySelector("[role=status]");
    const close = result.querySelector("button");
    if (!text || !close) return;
    text.textContent = warnings.length ? warnings.join("\n") : message;
    close.hidden = !warnings.length;
    close.onclick = () => {
      result.hidden = true;
      result.removeAttribute("data-warning");
      delete result.dataset.hasFailed;
      delete result.dataset.hasExpired;
    };
    result.toggleAttribute("data-warning", !!warnings.length);
    result.hidden = false;
  }
}

/** Notes older than this are dropped unsent; the moment has passed. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** 403 is the failed spam check. The note is a real person's, so it is kept
 * for a resend with a fresh token instead of dropped like bad input. */
const SPAM_CHECK = 403;

/** Match public/sw.js. Fresh and duplicate deliveries both return 201
 * with { ok: true }. A fallback page or an empty reply proves nothing. */
async function delivered(path: string, res: Response): Promise<boolean> {
  if (path !== "/api/inquiries") return res.ok;
  if (res.status !== 201) return false;
  return (await readReceipt(res)) !== null;
}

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
    const cutoff = Date.now() - MAX_AGE_MS;
    const pending = document.getElementById("outbox-pending");
    pendingIds = new Set(
      posts
        .filter(
          (p) => p.path === "/api/inquiries" && !p.notice && p.ts >= cutoff,
        )
        .map((p) => p.id),
    );
    if (pending) pending.hidden = pendingIds.size === 0;
    const drop = async (
      { id, path }: QueuedPost,
      sent: boolean,
      expired = false,
    ): Promise<void> => {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      if (path === "/api/inquiries") {
        receipt({ id, sent, expired }, true);
        receipts?.postMessage({ id, sent, expired });
      }
    };
    // Read notices and clear expired data even if the first network retry fails.
    const active: QueuedPost[] = [];
    for (const post of posts) {
      if (post.notice || post.ts < cutoff)
        await drop(post, false, post.notice ? post.notice === "expired" : true);
      else active.push(post);
    }
    // IndexedDB returns random UUID order. Match the worker's replay order.
    const waiting = new Set<string>();
    for (const post of active.sort((a, b) => a.ts - b.ts)) {
      if (post.thread && waiting.has(post.thread)) continue;
      try {
        const body =
          freshToken !== undefined && post.path === "/api/inquiries"
            ? withToken(post.body, await freshToken())
            : post.body;
        const res = await fetch(post.path, {
          signal: AbortSignal.timeout(30000),
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (res.status === SPAM_CHECK) {
          // If the site key or widget could not load, there may never be
          // a late token callback to wake us. Retry with a fresh check.
          if (post.path === "/api/inquiries") retryPending();
          if (post.thread) waiting.add(post.thread);
          continue;
        }
        if (rejected(res.status)) {
          // A permanent rejection must also update the visible message.
          await drop(post, false);
          continue;
        }
        if (!(await delivered(post.path, res))) {
          if (post.thread) waiting.add(post.thread);
          retryPending(res.ok ? undefined : res);
          continue;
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
    if (flushRequested) {
      flushRequested = false;
      flushOnPublicPage?.();
    }
  }
}

/** POSTs JSON, queuing it when offline. Doesn't throw. */
export async function queuePost(
  path: string,
  payload: unknown,
  id: string,
  thread: string,
  followUp: boolean,
): Promise<"sent" | "queued" | "check" | "rejected" | "failed"> {
  const body = JSON.stringify(payload);
  let dropped = false;
  if (!followUp) {
    try {
      const res = await fetch(path, {
        signal: AbortSignal.timeout(30000),
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (await delivered(path, res)) return "sent";
      if (res.ok) dropped = true;
      else retryPending(res);
      // The spam check wasn't finished. Not queued: the visitor is here and
      // can finish it.
      if (res.status === SPAM_CHECK) return "check";
      // Other 4xx means the server rejected it, such as bad input or a sold
      // painting, so don't queue it.
      if (rejected(res.status)) return "rejected";
    } catch {
      dropped = true;
    }
  }
  // The server failed or the network did: keep it to retry, if the browser
  // lets us. Private mode and blocked storage don't, and then the buyer
  // must hear it didn't go, not "saved".
  try {
    await enqueue(path, body, id, thread);
    if (dropped && path === "/api/inquiries") {
      connectionRetries = 0;
      retryPending();
    }
    return "queued";
  } catch {
    return "failed";
  }
}

/** Retry an unchanged note without allocating another ID or another copy. */
export function retryOutbox() {
  if (navigator.onLine) flushOnPublicPage?.();
}

/** The original form went away during an Astro navigation. Use the same
 * site-wide feedback as a background delivery, without displaying names. */
export function showInquiryResult(
  id: string,
  result: Awaited<ReturnType<typeof queuePost>>,
) {
  if (result === "queued") {
    pendingIds.add(id);
    const pending = document.getElementById("outbox-pending");
    if (pending) pending.hidden = false;
  } else {
    receipt({ id, sent: result === "sent" }, true);
  }
}

export function armOutboxFlush(
  freshToken: (retry: () => void) => Promise<string>,
): void {
  if (flushOnPublicPage) return;
  try {
    receipts = new BroadcastChannel("gallery-inquiry-delivery");
    receipts.onmessage = (event) => {
      if (event.data?.notice) flushOnPublicPage?.();
      else receipt(event.data);
    };
  } catch {
    // Storage restrictions may limit delivery feedback to the sending page.
  }
  let previous: HTMLElement | null = null;
  const flush = (): void => {
    if (document.getElementById("outbox-turnstile") === null) return;
    // A late check can finish while the 403 is still in flight. Coalesce
    // wakeups and re-read the outbox after the current pass completes.
    if (flushing) flushRequested = true;
    else void flushOutbox(() => freshToken(flush));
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
