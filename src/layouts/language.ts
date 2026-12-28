import { readJsonMap } from "../lib/page-data";

// Offers the site in the visitor's own language, once: when their
// browser prefers one of hers that this page isn't in. Picking a
// language (here or in the footer) is remembered, so the offer
// never comes back after "No thanks".
function rememberLanguage(code: string) {
  try {
    window.localStorage.setItem("site-lang", code);
  } catch {
    // Storage blocked: the offer may come back next visit.
  }
}
function savedLanguage() {
  try {
    return window.localStorage.getItem("site-lang");
  } catch {
    return null;
  }
}
function offerLanguage() {
  const box = document.getElementById("lang-offer");
  if (!(box instanceof HTMLElement) || box.dataset.wired === "1") return;
  box.dataset.wired = "1";
  const current = box.dataset.locale ?? "en";
  // A privacy question uses the painting form without its sales topic.
  // Keep that choice on both the language menu and the suggested link.
  const privacy =
    location.hash === "#inquiry-form" &&
    document.getElementById("inquiry-form") !== null;
  for (const a of document.querySelectorAll(".lang-pick a[data-lang]")) {
    if (!(a instanceof HTMLAnchorElement)) continue;
    if (privacy) a.hash = location.hash;
    a.addEventListener("click", () => rememberLanguage(a.dataset.lang ?? ""));
  }
  const offers = readJsonMap(box.dataset.offers);
  const saved = savedLanguage();
  if (saved === current) return;
  const wanted =
    saved !== null
      ? [saved]
      : (navigator.languages ?? [navigator.language]).map(
          (l) => String(l).toLowerCase().split("-")[0] ?? "",
        );
  for (const code of wanted) {
    if (code === current) return;
    const offer = offers.get(code) ?? null;
    if (
      offer === null ||
      typeof offer !== "object" ||
      !("text" in offer) ||
      typeof offer.text !== "string" ||
      !("href" in offer) ||
      typeof offer.href !== "string" ||
      !("no" in offer) ||
      typeof offer.no !== "string"
    )
      continue;
    const go = document.getElementById("lang-offer-go");
    const no = document.getElementById("lang-offer-no");
    if (!(go instanceof HTMLAnchorElement) || no === null) return;
    go.textContent = `${offer.text} →`;
    go.href = offer.href;
    if (privacy) go.hash = location.hash;
    go.lang = code;
    no.textContent = offer.no;
    no.lang = code;
    go.addEventListener("click", () => rememberLanguage(code));
    no.addEventListener("click", () => {
      rememberLanguage(current);
      box.hidden = true;
    });
    box.hidden = false;
    return;
  }
}
offerLanguage();
document.addEventListener("astro:page-load", offerLanguage);
// The language picker closes on a tap outside it or Escape.
if (window.__langPickWired !== true) {
  window.__langPickWired = true;
  document.addEventListener("click", (e) => {
    for (const d of document.querySelectorAll("details.lang-pick[open]")) {
      if (e.target instanceof Node && !d.contains(e.target))
        d.removeAttribute("open");
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const d of document.querySelectorAll("details.lang-pick[open]")) {
      d.removeAttribute("open");
      d.querySelector("summary")?.focus();
    }
  });
}
