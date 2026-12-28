import { api, getApiToken, setApiToken } from "../../lib/api";
import { $, isLocalPreview, maybe } from "../../lib/dom";
import { reportError } from "../../lib/report";

function createStatus(id: "admin-status" | "de-status") {
  let statusTimer = 0;
  /** Shows a toast that dismisses itself. The fade is opacity-only so reduced
   * motion keeps it. One timer drives both phases, so a new message cancels a
   * fade-out in progress. */
  return function setStatus(
    msg: string,
    isError = false,
    durationMs = 6000,
  ): void {
    // Agents see every error she was shown (pnpm logs --event studio.shown).
    if (isError) reportError("studio.shown", new Error(msg), {}, "warn");
    const el = maybe(id);
    if (el === null) return;
    window.clearTimeout(statusTimer);
    el.classList.remove("toast-out");
    el.textContent = msg;
    el.dataset.tone = isError ? "error" : "ok";
    el.classList.remove("toast-in");
    void el.offsetWidth;
    el.classList.add("toast-in");
    statusTimer = window.setTimeout(() => {
      const live = document.getElementById(id);
      if (live !== el) return;
      live.classList.add("toast-out");
      statusTimer = window.setTimeout(() => {
        const gone = document.getElementById(id);
        if (gone !== el) return;
        gone.textContent = "";
        gone.classList.remove("toast-in", "toast-out");
      }, 260);
    }, durationMs);
  };
}
export const setStatus = createStatus("admin-status");
export const editorStatus = createStatus("de-status");
/** Restarts the opacity fade-in animation on an element. */
export function fadeIn(el: HTMLElement): void {
  el.classList.remove("fade-in");
  void el.offsetWidth;
  el.classList.add("fade-in");
}

/** Unhides an element with a fade. Already-visible elements are left alone. */
export function reveal(el: HTMLElement): void {
  if (el.hidden) {
    el.hidden = false;
    fadeIn(el);
  }
}

/** True when saves should go to the localStorage practice overlay. A stored
 * token commits for real, and under `pnpm dev:studio` the local content API
 * writes the working tree without one. */
export async function useOverlayMode(): Promise<boolean> {
  if (!isLocalPreview() || getApiToken() !== "") return false;
  return !(await api.localBackend());
}

/** Page modules persist across Astro navigations. Only initialize the
 * matching page, once for each new DOM, even on the initial double fire. */
export function onStudioPage(marker: string, init: () => void) {
  const mounted = new WeakSet<HTMLElement>();
  function mount() {
    const root = document.getElementById(marker);
    if (!root || mounted.has(root)) return;
    mounted.add(root);
    $("leave-admin").addEventListener("click", () => {
      setApiToken("");
      window.location.href = "/";
    });

    init();
  }
  mount();
  document.addEventListener("astro:page-load", mount);
}
