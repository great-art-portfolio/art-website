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
// Remember the work, never the contact details. Even a fresh form after
// navigation must send a correction behind its original.
let pendingThreads = new Map<string, string | undefined>();

// Let the current form handle its own receipt. Detached forms are never
// consulted and the queue doesn't need to understand form edits.
type ReceiptHandler = (id: string, sent: boolean, message: string) => boolean;
const handlers = new WeakMap<HTMLElement, ReceiptHandler>();
export function onInquiryReceipt(status: HTMLElement, handle: ReceiptHandler) {
  handlers.set(status, handle);
}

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
  const tracked = pendingThreads.delete(value.id);
  const pending = document.getElementById("outbox-pending");
  if (pending && !pendingThreads.size) pending.hidden = true;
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
  if (formStatus && handlers.get(formStatus)?.(value.id, value.sent, message))
    return;
  if (tracked || local) {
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

/** The first attempt and every retry require the same receipt. Match
 * public/sw.js: a 201 without { ok: true } is not proof of delivery. */
async function postJson(path: string, body: string) {
  const res = await fetch(path, {
    signal: AbortSignal.timeout(30000),
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body,
  });
  if (res.status === SPAM_CHECK) return "check";
  if (rejected(res.status)) return "rejected";
  if (!res.ok) {
    retryPending(res);
    return "retry";
  }
  if (
    path === "/api/inquiries" &&
    (res.status !== 201 || !(await readReceipt(res)))
  )
    return "unverified";
  return "sent";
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
    pendingThreads = new Map(
      posts
        .filter(
          (p) => p.path === "/api/inquiries" && !p.notice && p.ts >= cutoff,
        )
        .map((p) => [p.id, p.thread]),
    );
    if (pending) pending.hidden = pendingThreads.size === 0;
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
        const result = await postJson(post.path, body);
        if (result === "rejected") {
          await drop(post, false);
          continue;
        }
        if (result !== "sent") {
          // A failed check or missing receipt may produce no online event.
          if (result !== "retry" && post.path === "/api/inquiries")
            retryPending();
          if (post.thread) waiting.add(post.thread);
          continue;
        }
      } catch {
        // A failed view count can precede a queued inquiry.
        if (pendingThreads.size) retryPending();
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

export type Delivery = "sent" | "queued" | "check" | "rejected" | "failed";

/** A correction joins its pending thread without racing the original.
 * A new note can go straight to the server, even with storage blocked. */
export async function sendInquiry(
  payload: { submissionId: string; [field: string]: unknown },
  thread: string,
  getToken: () => Promise<string>,
): Promise<Delivery> {
  const path = "/api/inquiries";
  const id = payload.submissionId;
  const followUp = [...pendingThreads.values()].includes(thread);
  const turnstileToken = followUp ? "" : await getToken();
  const body = JSON.stringify({ ...payload, turnstileToken });
  let dropped = false;
  if (!followUp) {
    try {
      const result = await postJson(path, body);
      if (result !== "retry" && result !== "unverified") return result;
      dropped = result === "unverified";
    } catch {
      dropped = true;
    }
  }
  try {
    await enqueue(path, body, id, thread);
  } catch {
    return "failed";
  }
  pendingThreads.set(id, thread);
  if (followUp) retryOutbox();
  if (dropped) {
    connectionRetries = 0;
    retryPending();
  }
  return "queued";
}

/** Retry an unchanged note without allocating another ID or another copy. */
export function retryOutbox() {
  if (navigator.onLine) flushOnPublicPage?.();
}

/** The original form went away during an Astro navigation. Use the same
 * site-wide feedback as a background delivery, without displaying names. */
export function showInquiryResult(id: string, result: Delivery) {
  if (result === "queued") {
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
