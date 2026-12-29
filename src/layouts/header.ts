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
syncHeaderHeight();
document.addEventListener("astro:page-load", syncHeaderHeight);

// Older browsers get the same 80px fade as the native scroll timeline.
if (
  !CSS.supports(
    "(animation-timeline: scroll(root)) and (animation-range: 0px 80px)",
  )
) {
  let header: HTMLElement | null = null;
  function syncScrollBar() {
    if (!header) return;
    const fill = Math.min(Math.max(window.scrollY / 80, 0), 1).toFixed(3);
    if (header.style.getPropertyValue("--bar") !== fill)
      header.style.setProperty("--bar", fill);
  }
  function setup() {
    header = document.querySelector(".site-header[data-scroll-bar]");
    syncScrollBar();
  }
  setup();
  document.addEventListener("astro:page-load", setup);
  window.addEventListener("scroll", syncScrollBar, { passive: true });
}

// Delay feedback so fast swaps don't flash. An aborted loader can finish
// after a newer one has already started on the same page.
document.addEventListener("astro:before-preparation", (event) => {
  const status = document.getElementById("page-progress");
  if (!status) return;
  const load = event.loader;
  event.loader = async () => {
    const timer = window.setTimeout(() => {
      status.textContent = status.dataset.label ?? "";
    }, 220);
    const clear = () => {
      clearTimeout(timer);
      status.textContent = "";
    };
    event.signal.addEventListener("abort", clear, { once: true });
    try {
      await load();
    } finally {
      event.signal.removeEventListener("abort", clear);
      if (!event.signal.aborted) clear();
    }
  };
});
