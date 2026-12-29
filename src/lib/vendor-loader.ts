/** On-demand loader for the vendored 3D bundles, which keeps about 1.4MB out
 * of Vite's graph. Uses <script> tags because Vite dev won't serve /public
 * files as modules. */
import type * as Ar from "./ar";
import { reportError } from "./report";
import { VENDOR_HASHES } from "./vendor-hashes";
import type { WallArWords } from "./wall-ar";

export const MODEL_VIEWER_URL = `/js/model-viewer.js?v=${VENDOR_HASHES["model-viewer.js"]}`;
export const AR_TOOLING_URL = `/js/ar-tooling.js?v=${VENDOR_HASHES["ar-tooling.js"]}`;

/** The ar-tooling entry points used by the admin flows. */
export type ArTooling = Pick<
  typeof Ar,
  "buildArModels" | "estimateDims" | "rebuildForDimFix"
>;

const pending = new Map<string, Promise<void>>();

/** Injects a <script> once per URL. Concurrent callers share one load; a
 * failed load is retried by the next caller. */
export function loadScript(src: string, module: boolean): Promise<void> {
  let p = pending.get(src);
  if (p === undefined) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src;
      if (module) el.type = "module";
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        // Forget the failure, so the next try loads it afresh instead of
        // failing until the page is reloaded.
        pending.delete(src);
        el.remove();
        reject(new Error(`Couldn't load ${src}`));
      };
      document.head.appendChild(el);
    });
    pending.set(src, p);
  }
  return p;
}

/** On Android Chrome 159 the renderer can crash on leaving immersive AR
 * (observed on the S24). Keep Scene Viewer, but avoid WebXR both here
 * and in model-viewer on that release. Firefox has a camera preview too. */
function skipWebXR(userAgent: string): boolean {
  return (
    /android/i.test(userAgent) && /(?:Chrome\/159\.|Firefox\/)/i.test(userAgent)
  );
}

export function arModes(userAgent: string): string {
  return /android/i.test(userAgent) && !skipWebXR(userAgent)
    ? "scene-viewer webxr quick-look"
    : "scene-viewer quick-look";
}

/** three.js draws AR through WebXR Layers whenever the browser lists
 * createProjectionLayer, without checking the session enabled them. Kiwi
 * (Chromium 137) lists it, then rejects the layer, so AR closed the moment
 * it opened. Hiding it sends three down the classic XRWebGLLayer path,
 * which every WebXR browser has; the viewer never asks for layers. */
export function hideXrLayers(): void {
  const binding: unknown = Reflect.get(window, "XRWebGLBinding");
  if (typeof binding !== "function") return;
  const proto: unknown = Reflect.get(binding, "prototype");
  if (typeof proto === "object" && proto !== null) {
    Reflect.deleteProperty(proto, "createProjectionLayer");
  }
}

/** Loads the viewer, which registers <model-viewer>. Idempotent. */
export function loadModelViewer(): Promise<void> {
  hideXrLayers();
  return loadScript(MODEL_VIEWER_URL, true);
}

/** Remembered for the visit: Google's viewer bounced, so later taps go
 * straight to ours. Storage can be blocked; then each page tries Google
 * once. */
const GOOGLE_OUT = "wallAr.googleOut";
function googleOut(): boolean {
  try {
    return sessionStorage.getItem(GOOGLE_OUT) === "1";
  } catch {
    // Blocked storage: try Google's viewer again.
    return false;
  }
}
function markGoogleOut(): void {
  try {
    sessionStorage.setItem(GOOGLE_OUT, "1");
  } catch {
    // Blocked storage: this page still remembers (see `fellBack`).
  }
}

/** Try Scene Viewer first on Android. A quick return switches this visit
 * to WebXR where available, or the independent camera and photo controls.
 * Never start the camera preview without tapping its own button. */
export function wireWallAr(
  viewer: HTMLElement,
  button: HTMLButtonElement,
  glb: string,
  words: WallArWords,
  onFail: () => void,
  onFallback: () => void,
): void {
  const android = /android/i.test(navigator.userAgent);
  const failed = (event: string, err: unknown, detail = {}) => {
    reportError(`ar.${event}`, err, { glb, ...detail });
    onFail();
  };
  let sessionStarted = false;
  viewer.addEventListener("ar-status", (e) => {
    const status: unknown =
      e instanceof CustomEvent ? Reflect.get(Object(e.detail), "status") : null;
    if (status === "session-started") sessionStarted = true;
    if (status === "failed") failed("viewer_failed", new Error("AR failed"));
  });

  let ours = false;
  let fellBack = false;
  const api = skipWebXR(navigator.userAgent) ? undefined : window.WallAr;
  const offerCamera = () => {
    button.hidden = true;
    const mount = viewer.closest("#ar-mount");
    if (mount instanceof HTMLElement) mount.dataset.wall = "camera";
  };
  if (android && (googleOut() || /firefox/i.test(navigator.userAgent)) && !api)
    offerCamera();
  if (android && api !== undefined) {
    void api.supported().then((ok) => {
      ours = ok;
      // Google's viewer already bounced earlier in this visit, so this
      // button opens ours: say so here too, not only on the page it
      // bounced on.
      if (googleOut()) {
        if (ok) onFallback();
        else offerCamera();
      }
    });
  }
  const startOurs = (afterBounce: boolean) => {
    if (api === undefined) return;
    api.start({ glb, words }).catch((err: unknown) => {
      if (Reflect.get(Object(err), "opened") === true) {
        failed("wall_stopped", err);
      } else if (!afterBounce) {
        failed("wall_start_failed", err);
      }
      // After a bounce the browser may want a fresh tap: the button now
      // opens ours, and its label says so.
    });
  };
  // Google's viewer can't report failure: when the Google app's viewer
  // crashes it hands straight back to the page, and when the browser
  // blocks it nothing happens at all. Either way, fall back to ours.
  let watching = false;
  const watchGoogle = () => {
    if (watching) return;
    watching = true;
    sessionStarted = false;
    let hiddenAt = 0;
    const toOurs = (event: string, detail = {}) => {
      if (viewer.isConnected === false) return;
      reportError(
        `ar.${event}`,
        new Error("Google's viewer didn't stay open"),
        { glb, ...detail },
        "warn",
      );
      markGoogleOut();
      if (!ours) {
        offerCamera();
        // The native button might have been at the bottom of the screen.
        viewer
          .closest("#ar-mount")
          ?.querySelector("#wall-option")
          ?.scrollIntoView({ block: "nearest" });
        return;
      }
      fellBack = true;
      onFallback();
      startOurs(true);
    };
    // The page loses focus when the viewer opens, and often isn't even
    // hidden before a crashing viewer hands it back, so focus is the signal.
    // Acting at once keeps the tap's user activation, which our viewer
    // needs to start.
    let settled = false;
    let timer = 0;
    const stop = () => {
      settled = true;
      watching = false;
      window.clearTimeout(timer);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    const onBlur = () => {
      if (hiddenAt === 0) hiddenAt = performance.now();
    };
    const onFocus = () => {
      if (viewer.isConnected === false) {
        stop();
        return;
      }
      if (hiddenAt === 0 || settled) return;
      const away = performance.now() - hiddenAt;
      stop();
      if (away < 1500) toOurs("viewer_bounced", { ms: Math.round(away) });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") onBlur();
      else onFocus();
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    timer = window.setTimeout(() => {
      if (settled || hiddenAt !== 0) {
        watching = false;
        return;
      }
      stop();
      if (!sessionStarted) toOurs("viewer_not_opened");
    }, 3000);
  };

  button.addEventListener("click", (e) => {
    if (!android) return;
    if (ours && (fellBack || googleOut())) {
      // model-viewer listens on the button's slot; keep the tap ours.
      e.stopPropagation();
      startOurs(false);
      return;
    }
    watchGoogle();
  });
}

/** Loads the AR builder and returns the window.ArTooling global. */
export async function loadArTooling(): Promise<ArTooling> {
  await loadScript(AR_TOOLING_URL, false);
  const api = window.ArTooling;
  if (api === undefined) throw new Error("The AR builder didn't start.");
  return api;
}
