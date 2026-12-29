import { watchPhoto } from "./photo-source";

const key = "barbart.favourites";
let saved = new Set<string>();

function readSaved() {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(values))
      saved = new Set(values.filter((v): v is string => typeof v === "string"));
  } catch {
    // Private storage may be unavailable. Keep this visit's choices.
  }
}

function paintSaved() {
  const panel = document.getElementById("favourites");
  const list = panel?.querySelector("ul");
  const count = document.getElementById("favourite-count");
  const cards: HTMLAnchorElement[] = [];
  for (const heart of document.querySelectorAll<HTMLButtonElement>(
    "[data-favourite]",
  )) {
    const active = saved.has(heart.dataset.favourite ?? "");
    heart.setAttribute("aria-pressed", String(active));
    const link =
      heart.parentElement?.querySelector<HTMLAnchorElement>("a.card");
    if (active && link) cards.push(link);
  }
  if (count) count.textContent = String(cards.length);
  const toggle = document.getElementById("favourites-toggle");
  if (!list || !panel || !toggle) return;
  // A storage update from another tab mustn't drop keyboard focus.
  const focused = list.querySelector<HTMLAnchorElement>("a:focus");
  toggle.hidden = cards.length === 0;
  if (toggle.hidden) {
    if (focused || document.activeElement === toggle)
      document.querySelector<HTMLAnchorElement>(".collection a.card")?.focus();
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    list.replaceChildren();
  }
  if (panel.hidden) return;
  list.replaceChildren();
  let resume = toggle;
  for (const card of cards) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = card.href;
    link.dataset.astroPrefetch = "false";
    const image = card.querySelector("img");
    if (image) {
      const thumbnail = new Image();
      thumbnail.alt = "";
      thumbnail.loading = "lazy";
      thumbnail.fetchPriority = "low";
      thumbnail.addEventListener(
        "error",
        () => {
          thumbnail.src = card.dataset.thumb || image.src;
        },
        { once: true },
      );
      thumbnail.src = image.currentSrc || card.dataset.thumb || image.src;
      link.appendChild(thumbnail);
    }
    link.appendChild(
      document.createTextNode(
        card.querySelector(".caption-title")?.textContent ?? "",
      ),
    );
    item.appendChild(link);
    list.appendChild(item);
    if (focused?.href === link.href) resume = link;
  }
  if (focused) resume.focus({ preventScroll: true });
}

function showSaved(open: boolean) {
  const panel = document.getElementById("favourites");
  if (!panel) return;
  panel.hidden = !open;
  document
    .getElementById("favourites-toggle")
    ?.setAttribute("aria-expanded", String(open));
  paintSaved();
}

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest("button");
  if (button?.id === "favourites-toggle") {
    showSaved(button.getAttribute("aria-expanded") !== "true");
    return;
  }
  const id = button?.dataset.favourite;
  if (!id) return;
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  try {
    localStorage.setItem(key, JSON.stringify([...saved]));
  } catch {
    // The in-memory set still works for this visit.
  }
  paintSaved();
});

// Store the return point on this history entry. A direct link to another
// painting must never inherit an unrelated gallery visit.
type Visit = {
  home: string;
  top: number;
  open: boolean;
  focus: { href: string; saved: boolean } | null;
};
let restoreFocus: Visit["focus"] = null;
let visit: Visit | undefined = history.state?.galleryVisit;
let returning = false;
document.addEventListener("astro:before-preparation", (event) => {
  const link = event.sourceElement;
  returning =
    visit?.home === event.to.pathname &&
    (event.navigationType === "traverse" || !!link?.closest(".crumbs"));
  if (
    link?.matches("a.card, #favourites a") &&
    document.getElementById("gallery-static")
  ) {
    visit = {
      home: event.from.pathname,
      top: window.scrollY,
      focus:
        link instanceof HTMLAnchorElement && link.matches(":focus-visible")
          ? { href: link.href, saved: !!link.closest("#favourites") }
          : null,
      open: document.getElementById("favourites")?.hidden === false,
    };
  } else if (!returning && !link?.matches("[data-neighbour], #compare-link")) {
    visit = undefined;
  }
});
document.addEventListener("astro:after-swap", () => {
  if (returning && visit) {
    showSaved(visit.open);
    restoreFocus = visit.focus;
    window.scrollTo({ top: visit.top, behavior: "instant" });
    visit = undefined;
  } else if (visit) {
    history.replaceState({ ...history.state, galleryVisit: visit }, "");
  } else {
    visit = history.state?.galleryVisit;
  }
  returning = false;
});

// Only horizontal single-finger gestures on the framed painting navigate.
// Keep vertical scrolling, edge gestures, pinching and fullscreen panning.
function wireSwipe() {
  const wrap = document.querySelector<HTMLElement>(
    "#main[data-mode=buy] #photo-wrap",
  );
  if (
    !wrap ||
    wrap.dataset.swipe ||
    !document.querySelector("[data-neighbour]")
  )
    return;
  wrap.dataset.swipe = "1";
  let start: Touch | undefined;
  wrap.addEventListener(
    "touchstart",
    (event) => {
      const first = event.touches[0];
      start =
        event.touches.length === 1 &&
        first &&
        first.clientX > 24 &&
        first.clientX < innerWidth - 24
          ? first
          : undefined;
    },
    { passive: true },
  );
  wrap.addEventListener("touchcancel", () => {
    start = undefined;
  });
  wrap.addEventListener(
    "touchend",
    (event) => {
      const from = start;
      start = undefined;
      const to = event.changedTouches[0];
      if (
        !from ||
        !to ||
        event.touches.length ||
        wrap.classList.contains("in-room")
      )
        return;
      const dx = to.clientX - from.clientX;
      if (
        Math.abs(dx) < 55 ||
        Math.abs(dx) < Math.abs(to.clientY - from.clientY) * 1.6
      )
        return;
      if (event.cancelable) event.preventDefault();
      document
        .querySelector<HTMLAnchorElement>(
          dx < 0 ? '[data-neighbour="next"]' : '[data-neighbour="previous"]',
        )
        ?.click();
    },
    { passive: false },
  );
}

function wireComparison() {
  const choices = document.getElementById("room-select");
  const link = document.querySelector<HTMLAnchorElement>("#compare-link");
  const image = document.querySelector<HTMLImageElement>(
    "#room-view .room-painting",
  );
  const art = image?.parentElement;
  const light = art?.querySelector<HTMLElement>(".room-light");
  const options = document.getElementById("room-options");
  const summary = document.getElementById("comparison");
  const title = document.getElementById("compare-title");
  const price = document.getElementById("compare-price");
  const heart = document.querySelector<HTMLElement>(
    ".browse-tools [data-favourite]",
  );
  const error = options?.querySelector<HTMLElement>("[role=status]");
  if (
    !(choices instanceof HTMLSelectElement) ||
    !options ||
    !summary ||
    !title ||
    !link ||
    !image ||
    !art ||
    !light ||
    !error ||
    choices.dataset.wired
  )
    return;
  choices.dataset.wired = "1";
  const home = choices.value;
  let homeSrc = image.src;
  let shown = home;
  let generation = 0;
  const compare = async () => {
    const option = choices.selectedOptions[0];
    // The room may have recovered a failed preload with a fresh URL.
    // Remember the image that actually opened before replacing it.
    if (shown === home) homeSrc = image.currentSrc || image.src;
    const src = option?.value === home ? homeSrc : option?.dataset.src;
    if (!option || !src) return;
    const current = ++generation;
    error.hidden = true;
    // Leave the previous painting and its details together until ready.
    if (option.value !== home) {
      const next = new Image();
      next.src = src;
      try {
        await next.decode();
      } catch {
        if (generation === current) {
          choices.value = shown;
          error.hidden = false;
        }
        return;
      }
    }
    if (generation !== current || !choices.isConnected) return;
    art.style.cssText = option.dataset.art ?? "";
    light.style.cssText = option.dataset.light ?? "";
    image.src = src;
    image.alt = option.dataset.alt ?? "";
    shown = option.value;
    title.textContent = option.dataset.title ?? "";
    if (price) price.textContent = option.dataset.price ?? "";
    if (heart) {
      heart.dataset.favourite = option.dataset.favouriteKey ?? "";
      heart.setAttribute("aria-label", heart.title + " · " + title.textContent);
      paintSaved();
    }
    link.href = shown;
    summary.hidden = shown === home;
    options.toggleAttribute("data-comparing", shown !== home);
  };
  const reset = () => {
    // A failed comparison already reverted the selection to the original.
    error.hidden = true;
    if (choices.value !== home || shown !== home) {
      choices.value = home;
      void compare();
    }
  };
  choices.addEventListener("change", () => void compare());
  document.getElementById("room-toggle")?.addEventListener("click", reset);
  document.getElementById("compare-back")?.addEventListener("click", () => {
    reset();
    choices.focus({ preventScroll: true });
  });
}

function initVisit() {
  for (const image of document.querySelectorAll<HTMLImageElement>(
    "a.card picture img",
  ))
    watchPhoto(image);
  paintSaved();
  // The saved list is rebuilt during page-load. Focus the final link.
  if (restoreFocus) {
    const { href, saved } = restoreFocus;
    restoreFocus = null;
    const links = document.querySelectorAll<HTMLAnchorElement>(
      saved ? "#favourites a" : "a.card",
    );
    for (const link of links) {
      if (link.href !== href) continue;
      link.focus({ preventScroll: true });
      break;
    }
  }
  wireSwipe();
  wireComparison();
}
readSaved();
initVisit();
document.addEventListener("astro:page-load", initVisit);
window.addEventListener("storage", (event) => {
  if (event.key === key || event.key === null) {
    readSaved();
    paintSaved();
  }
});
