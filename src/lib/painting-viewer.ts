import type { Strings } from "../i18n/en";
// Only load the vendor renderer when the visitor reaches the 3D stage.
import { arModes, loadModelViewer, wireWallAr } from "./vendor-loader";
import { reportError } from "./report";

const initial = "-25deg 85deg";
// model-viewer remembers rejected downloads by URL across page transitions.
// Give each retry a fresh key without changing the HTTP resource.
const failures = new Map<string, number>();
/** Tracks whether the last navigation input was keyboard Tab (once per session). */
let viaKeys = false;
let kbdFocusTrackWired = false;
function wireKbdFocusTracking() {
  if (kbdFocusTrackWired) return;
  kbdFocusTrackWired = true;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab") viaKeys = true;
  });
  document.addEventListener("pointerdown", () => {
    viaKeys = false;
  });
}

/** A line under the 3D preview for a few seconds: the wall view didn't
 * open, instead of the button doing nothing. */
let arFailedTimer = 0;
function showArNote(mount: HTMLElement, msg: string) {
  const el = mount.querySelector("#ar-status");
  if (el === null) return;
  window.clearTimeout(arFailedTimer);
  el.textContent = msg;
  el.classList.add("show");
  arFailedTimer = window.setTimeout(() => el.classList.remove("show"), 8000);
}

export async function mountViewer(
  mount: HTMLElement,
  stage: HTMLElement,
  glb: string,
  usdz: string,
  alt: string,
  title: string,
  pageMsg: (key: keyof Strings["paintingClient"]) => string,
) {
  await loadModelViewer();
  // If the studio has already started rebuilding, its new preview wins.
  if (
    !stage.isConnected ||
    mount.dataset.wiredSrc !== glb ||
    !stage.querySelector(".ar-skeleton")
  )
    return;
  if (!customElements.get("model-viewer"))
    throw new Error("The viewer didn't start.");
  const el = document.createElement("model-viewer");
  const attempt = failures.get(glb) ?? 0;
  el.setAttribute("src", attempt ? glb + "#retry-" + attempt : glb);
  if (usdz !== "") el.setAttribute("ios-src", usdz);
  // Reuse the browser's selected source. A responsive fallback URL
  // may download another image while the painting is still loading.
  const photo = document.querySelector("#photo-wrap picture img");
  if (photo instanceof HTMLImageElement) {
    const reuse = () => {
      if (photo.currentSrc) el.setAttribute("poster", photo.currentSrc);
    };
    if (photo.currentSrc) reuse();
    else photo.addEventListener("load", reuse, { once: true });
  }
  el.setAttribute("loading", "lazy");
  el.setAttribute("ar", "");
  // Keep the native mode order and the in-browser fallback.
  el.setAttribute("ar-modes", arModes(navigator.userAgent));
  el.setAttribute("ar-scale", "fixed");
  el.setAttribute("ar-placement", "wall");
  el.setAttribute("camera-controls", "");
  // Show the canvas edge at the fitted distance. Leave room to zoom out.
  let distance = "100%";
  let target = "auto auto auto";
  el.cameraOrbit = `${initial} ${distance}`;
  el.setAttribute("max-camera-orbit", "auto auto 150%");
  el.setAttribute("interaction-prompt", "none");
  // Vertical swipes scroll the page, and horizontal drags rotate
  // the model. Otherwise phones capture the scroll.
  el.setAttribute("touch-action", "pan-y");
  el.setAttribute("alt", alt === "" ? title : alt);
  el.style.width = "100%";
  el.style.borderRadius = "1rem";
  // model-viewer shows the slotted button only where AR works.
  const arButton = document.createElement("button");
  arButton.slot = "ar-button";
  arButton.type = "button";
  arButton.className = "ar-button";
  arButton.textContent = pageMsg("viewOnWall") || "View on your wall";

  // One focus ring: hide the inner blue one, and mark keyboard
  // focus so the accent ring shows on the viewer instead.
  void customElements.whenDefined("model-viewer").then(() => {
    const inner = el.shadowRoot?.querySelector(".userInput");
    if (inner instanceof HTMLElement) inner.style.outline = "none";
  });
  wireKbdFocusTracking();
  el.addEventListener("keydown", () => {
    viaKeys = true;
  });
  el.addEventListener("focusin", () => {
    if (viaKeys) el.setAttribute("data-kbd-focus", "");
  });
  el.addEventListener("focusout", () => el.removeAttribute("data-kbd-focus"));
  // appendChild, since the Workers types give append() HTMLRewriter's
  // signature.
  el.appendChild(arButton);
  wireWallAr(
    el,
    arButton,
    glb,
    {
      move: pageMsg("arMove") || "Move your phone slowly",
      stuck: pageMsg("arStuck") || "Point at the floor for a moment",
      aim: pageMsg("arAim") || "Point at the wall",
      tap: pageMsg("arTap") || "Tap to hang it here",
      hint: pageMsg("arHint") || "Point at a switch or outlet on the wall",
      close: pageMsg("arClose") || "Close",
    },
    () =>
      showArNote(
        mount,
        pageMsg("arFailed") || "The wall view didn't open. Please try again.",
      ),
    // Google's viewer closed at once: the same button now opens ours.
    () =>
      (arButton.textContent =
        pageMsg("arTryFallback") || "Try again with fallback"),
  );
  // An empty slot hides the loading bar, which the wall shadow
  // smeared into a grey band across the top.
  const noBar = document.createElement("span");
  noBar.slot = "progress-bar";
  el.appendChild(noBar);

  const refreshWallHint = () => {
    const android = /android/i.test(navigator.userAgent);
    if (el.canActivateAR) {
      mount.dataset.wall = android ? "android" : "quick-look";
      return;
    }
    // model-viewer excludes Firefox from Scene Viewer. Without WebXR
    // its entire button slot is hidden. Offer the same public painting in
    // Chrome, where both Google's viewer and our fallback can run.
    const chrome = stage.querySelector("a.ar-chrome");
    if (
      android &&
      /firefox/i.test(navigator.userAgent) &&
      chrome instanceof HTMLAnchorElement
    ) {
      const { host, pathname, protocol } = location;
      chrome.href = `intent://${host}${pathname}#ar-mount#Intent;scheme=${protocol.slice(0, -1)};package=com.android.chrome;action=android.intent.action.VIEW;end;`;
      mount.dataset.wall = "chrome";
    } else {
      delete mount.dataset.wall;
    }
  };
  const setView = (angle: string, instant = false) => {
    // Reset zoom and pan along with the angle, even on a repeated tap.
    el.cameraOrbit = `${angle} ${distance}`;
    el.cameraTarget = target;
    el.fieldOfView = "auto";
    if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches)
      el.jumpCameraToGoal();
  };
  const front = mount.querySelector("#ar-front");
  const reset = mount.querySelector("#ar-reset");
  if (front instanceof HTMLButtonElement)
    front.onclick = () => setView("0deg 90deg");
  if (reset instanceof HTMLButtonElement)
    reset.onclick = () => setView(initial);
  el.addEventListener(
    "load",
    () => {
      if (!el.isConnected) return;
      refreshWallHint();
      if (mount.hasAttribute("data-wall")) {
        // Aim a little below centre to leave the wall button clear. The
        // fitted distance scales with the diagonal, so back up for tall
        // paintings to give them the same headroom as a square canvas.
        const { x, y } = el.getDimensions();
        target = `auto ${-0.115 * y}m auto`;
        if (y > x)
          distance = `${Math.ceil((100 * Math.SQRT2 * y) / Math.hypot(x, y))}%`;
        setView(initial, true);
      }
      stage.dataset.state = "ready";
    },
    { once: true },
  );
  el.addEventListener("ar-status", refreshWallHint);
  el.addEventListener(
    "error",
    () => {
      if (!el.isConnected) return;
      reportError("ar.model", new Error("Could not display 3D model"), { glb });
      failures.set(glb, attempt + 1);
      el.remove();
      mount.removeAttribute("data-wall");
      stage.dataset.state = "error";
      if (front instanceof HTMLButtonElement) front.onclick = null;
      if (reset instanceof HTMLButtonElement) reset.onclick = null;
    },
    { once: true },
  );
  // The buyer stage keeps the placeholder for loading and retry. The studio
  // replaces its preview when the artist picks another photo.
  if (stage.querySelector("#ar-retry")) stage.appendChild(el);
  else {
    delete stage.dataset.state;
    stage.replaceChildren(el);
  }
}
