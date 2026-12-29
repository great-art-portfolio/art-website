import { setApiToken } from "../lib/studio-token";

// Every studio page has the same exit, including metrics, previews and
// painting rooms. Clear the browser's backup sign-in before following it.
document.addEventListener(
  "click",
  (event) => {
    if (event.target instanceof Element && event.target.closest("#leave-admin"))
      setApiToken("");
  },
  { capture: true },
);

// Public pages: the header is clear at the top of the page and the
// translucent bar fills in with the scroll itself over the first
// 80px (--bar goes 0 to 1), so it moves as fast as the page does.
// The header is replaced on every navigation, so look it up on each
// call.
function applyHeaderHeight(header: HTMLElement) {
  const h = Math.ceil(header.getBoundingClientRect().height);
  if (h > 0) {
    document.documentElement.style.setProperty("--header-h", `${h}px`);
  }
}
function syncHeaderHeight() {
  const header = document.querySelector(".site-header");
  if (!(header instanceof HTMLElement)) return;
  applyHeaderHeight(header);
  if (
    header.dataset.heightWired !== "1" &&
    typeof ResizeObserver !== "undefined"
  ) {
    header.dataset.heightWired = "1";
    const ro = new ResizeObserver(() => {
      if (header.isConnected) applyHeaderHeight(header);
      else ro.disconnect();
    });
    ro.observe(header);
  }
}
const barDistance = 80;
let barFull = false;
function syncScrollBar() {
  const header = document.querySelector(".site-header[data-scroll-bar]");
  if (!(header instanceof HTMLElement)) return;
  const bar = Math.min(Math.max(window.scrollY / barDistance, 0), 1);
  barFull = bar === 1;
  header.style.setProperty("--bar", bar.toFixed(3));
  header.toggleAttribute("data-scrolled", bar > 0);
}
let scrollBarQueued = false;
function queueScrollBar() {
  if (scrollBarQueued) return;
  // Leave the header alone while browsing the collection. Page
  // changes still sync the new header even at the same scroll offset.
  if (barFull && window.scrollY >= barDistance) return;
  scrollBarQueued = true;
  window.requestAnimationFrame(() => {
    scrollBarQueued = false;
    syncScrollBar();
  });
}
syncHeaderHeight();
syncScrollBar();
if (window.__scrollBarWired !== true) {
  window.__scrollBarWired = true;
  window.addEventListener("scroll", queueScrollBar, { passive: true });
  document.addEventListener("astro:page-load", () => {
    syncHeaderHeight();
    syncScrollBar();
  });
}
