/**
 * Cloudflare Turnstile loader shared by the inquiry form and the collector
 * modal. Each form fetches the site key from /api/status, loads the script
 * once, and renders into its own mount to get a token the backend verifies.
 *
 * See:
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
 *
 * The module has no imports so node unit tests can load it directly.
 */

let siteKeyPromise: Promise<string> | null = null;
let scriptPromise: Promise<void> | null = null;

/** Extracts the public site key from /api/status JSON, or "" when missing. */
export function extractSiteKey(data: unknown): string {
  if (data !== null && typeof data === "object" && "turnstileSiteKey" in data) {
    const raw = (data as { turnstileSiteKey?: unknown }).turnstileSiteKey;
    return typeof raw === "string" ? raw : "";
  }
  return "";
}

export function getTurnstileSiteKey(): Promise<string> {
  if (siteKeyPromise === null) {
    siteKeyPromise = fetch("/api/status", { signal: AbortSignal.timeout(8000) })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        const key = extractSiteKey(data);
        // Never cache empty/transient failures so reconnecting can recover.
        if (key === "") siteKeyPromise = null;
        return key;
      })
      .catch(() => {
        siteKeyPromise = null;
        return "";
      });
  }
  return siteKeyPromise;
}

function loadTurnstileScript(): Promise<void> {
  if (scriptPromise !== null) return scriptPromise;
  scriptPromise = new Promise<void>((resolve) => {
    if (typeof document === "undefined") {
      resolve();
      return;
    }
    if (document.getElementById("turnstile-script") !== null) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.id = "turnstile-script";
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    // Bound the download itself. The token timer only starts after this
    // promise settles. Ignore a late event from an abandoned script.
    const fail = () => {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      script.remove();
      scriptPromise = null;
      resolve();
    };
    const timer = setTimeout(fail, 12000);
    script.onload = () => {
      if (!window.turnstile) return fail();
      clearTimeout(timer);
      resolve();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** One rendered widget: its id, mount element, the unused token (if any), and
 * sends waiting for the next one. Tokens are single-use, so each send takes
 * the current token and resets the widget to mint another. */
interface Widget {
  id: string;
  mount: HTMLElement;
  token: string;
  waiters: Array<(token: string) => void>;
}

const widgets = new Map<string, Widget>();
/** Sends that asked before the widget rendered, keyed by mount. */
const early = new Map<string, Array<(token: string) => void>>();
// Only a timed-out outbox wait needs waking. A normal widget reset
// also issues a token and must never start another delivery.
const late = new Map<string, () => void>();

function deliver(mountSelector: string, token: string): void {
  const widget = widgets.get(mountSelector);
  if (widget === undefined) return;
  const next = widget.waiters.shift();
  if (next !== undefined) return next(token);
  widget.token = token;
  const wake = late.get(mountSelector);
  if (token && wake) {
    late.delete(mountSelector);
    wake();
  }
}

/**
 * Renders Turnstile into mountSelector once. Does nothing when the key or
 * mount is missing or the mount has already rendered. Safe to call on every
 * page load, since it looks up the mount each time. Sends get their token
 * from takeTurnstileToken.
 */
export function ensureTurnstile(mountSelector: string): void {
  if (typeof document === "undefined") return;
  void getTurnstileSiteKey().then((key) => {
    if (key === "") return;
    void loadTurnstileScript().then(() => {
      const mount = document.querySelector(mountSelector);
      if (!(mount instanceof HTMLElement)) return;
      if (mount.dataset.turnstileWired === "1") return;
      const api = window.turnstile;
      if (api === undefined) return;
      mount.dataset.turnstileWired = "1";
      // A View Transitions swap brings a fresh mount; forget the old one.
      const stale = widgets.get(mountSelector);
      const widget: Widget = {
        id: "",
        mount,
        token: "",
        waiters: [
          ...(stale?.waiters ?? []),
          ...(early.get(mountSelector) ?? []),
        ],
      };
      widgets.set(mountSelector, widget);
      early.delete(mountSelector);
      try {
        const id = api.render(mountSelector, {
          sitekey: key,
          // A late callback from the previous page must not replace or
          // expire the check on the new form with the same selector.
          callback: (token) => {
            if (widgets.get(mountSelector) === widget)
              deliver(mountSelector, token);
          },
          "expired-callback": () => {
            widget.token = "";
          },
        });
        widget.id = typeof id === "string" ? id : "";
      } catch {
        mount.dataset.turnstileWired = "";
        for (const settle of widget.waiters.splice(0)) settle("");
      }
    });
  });
}

/**
 * The token for one send, or "" when Turnstile is off, failed to load, or
 * no token arrived within waitMs (the server then answers 403 and the
 * caller asks the visitor to finish the check). Waits for the widget when
 * it is still loading, then resets it so the next send gets a fresh one.
 */
export async function takeTurnstileToken(
  mountSelector: string,
  waitMs = 15_000,
  onLateToken?: () => void,
): Promise<string> {
  late.delete(mountSelector);
  if ((await getTurnstileSiteKey()) === "") return "";
  // Blocked or offline: no widget will ever render, so don't make the
  // visitor wait for one.
  await loadTurnstileScript();
  if (typeof window === "undefined" || window.turnstile === undefined) {
    return "";
  }
  const existing = widgets.get(mountSelector);
  // A previous page's widget is gone after View Transitions; drop it so
  // background replay doesn't stall 15s waiting on a detached mount.
  const widget =
    existing !== undefined && existing.mount.isConnected === false
      ? undefined
      : existing;
  if (existing !== undefined && widget === undefined) {
    widgets.delete(mountSelector);
  }
  if (
    widget === undefined &&
    typeof document !== "undefined" &&
    document.querySelector(mountSelector) === null &&
    (early.get(mountSelector)?.length ?? 0) === 0
  ) {
    return "";
  }
  // A failed render has no callback. The next submit tries rendering again.
  if (widget && widget.mount.dataset.turnstileWired !== "1") return "";
  let token: string;
  if (widget !== undefined && widget.token !== "") {
    token = widget.token;
    widget.token = "";
  } else {
    token = await new Promise<string>((resolve) => {
      let done = false;
      const settle = (t: string): void => {
        if (done) return;
        done = true;
        resolve(t);
      };
      if (widget !== undefined) widget.waiters.push(settle);
      else
        early.set(mountSelector, [...(early.get(mountSelector) ?? []), settle]);
      setTimeout(() => {
        if (done) return;
        // Give up quietly; a token that shows up later stays for the retry.
        if (onLateToken) late.set(mountSelector, onLateToken);
        const w = widgets.get(mountSelector);
        if (w !== undefined) w.waiters = w.waiters.filter((x) => x !== settle);
        const e = early.get(mountSelector);
        if (e !== undefined)
          early.set(
            mountSelector,
            e.filter((x) => x !== settle),
          );
        settle("");
      }, waitMs);
    });
  }
  const current = widgets.get(mountSelector);
  if (token !== "" && current !== undefined && current.id !== "") {
    try {
      window.turnstile?.reset(current.id);
    } catch {
      // A failed reset just means the next send waits for a new check.
    }
  }
  return token;
}

/** Clears cached promises. For unit tests. */
export function __resetTurnstileCache(): void {
  siteKeyPromise = null;
  scriptPromise = null;
  widgets.clear();
  early.clear();
  late.clear();
}
