import { getApiToken } from "../../lib/studio-token";
import { pageMsg, readPageData, say } from "./data";

/** Shows the studio link when this browser has an admin token. */
export function initAdmin() {
  const bar = document.getElementById("admin-bar");
  if (bar === null || bar.dataset.wired === "1") return;
  if (getApiToken() === "") return;
  bar.dataset.wired = "1";
  bar.hidden = false;
}

const pending = new WeakMap<HTMLButtonElement, object>();
let buyPageshowWired = false;
function wireBuyPageshow() {
  if (buyPageshowWired) return;
  buyPageshowWired = true;
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    const btnEl = document.getElementById("buy-now");
    const status = document.getElementById("buy-status");
    if (btnEl instanceof HTMLButtonElement) {
      pending.delete(btnEl);
      btnEl.disabled = false;
    }
    if (status !== null) say(status, "");
  });
}

// Card checkout. The box stays hidden unless the site has Stripe on,
// and then "Interested?" steps back to a quieter question button.
export function initBuy() {
  const box = document.getElementById("buy-box");
  const btnEl = document.getElementById("buy-now");
  const btn = btnEl instanceof HTMLButtonElement ? btnEl : null;
  const status = document.getElementById("buy-status");
  if (box === null || btn === null || status === null) return;
  if (box.dataset.wired === "1") return;
  box.dataset.wired = "1";
  void import("../../lib/checkout").then(
    ({ checkoutAvailable, startCheckout }) =>
      checkoutAvailable().then((on) => {
        if (!on || !document.contains(box)) return;
        box.hidden = false;
        const ask = document.getElementById("inquiry-reveal");
        if (ask !== null) {
          ask.classList.add("is-quiet");
          ask.textContent = pageMsg("askQuestion");
        }
        // Back from Stripe restores the page from the cache with the
        // button still disabled.
        wireBuyPageshow();
        btn.addEventListener("click", () => {
          if (btn.disabled || pending.has(btn)) return;
          const attempt = {};
          pending.set(btn, attempt);
          const live = readPageData();
          const locale = document.getElementById("main")?.dataset.locale ?? "";
          btn.disabled = true;
          say(status, pageMsg("openingCheckout"));
          void startCheckout({
            slug: live.slug,
            labelPath: live.labelPath,
            title: live.title,
            priceCents: live.priceCents,
            locale,
            fallbackError: pageMsg("checkoutUnavailable"),
          }).then((result) => {
            // A later painting has its own checkout, even on the same URL.
            if (!btn.isConnected || pending.get(btn) !== attempt) return;
            pending.delete(btn);
            if ("url" in result) {
              window.location.assign(result.url);
              return;
            }
            btn.disabled = false;
            say(status, result.error);
          });
        });
      }),
  );
}

// Buyer share button. Uses the share sheet where available, otherwise
// copies the link and shows a check for two seconds. On failure the
// button gets a text label.
export function initPageShare() {
  const btnEl = document.getElementById("pg-share");
  const btn = btnEl instanceof HTMLButtonElement ? btnEl : null;
  if (btn === null || btn.dataset.wired === "1") return;
  btn.dataset.wired = "1";
  const nativeShare =
    typeof navigator.share === "function" &&
    (typeof navigator.canShare !== "function" ||
      navigator.canShare({ url: window.location.href }));
  if (!nativeShare) btn.setAttribute("aria-label", pageMsg("copyLink"));
  btn.hidden = false;
  btn.addEventListener("click", () => {
    const live = readPageData();
    void import("../../lib/page-share").then(({ sharePaintingPage }) =>
      sharePaintingPage({
        title: live.title,
        priceCents: live.priceCents,
        url: window.location.href,
      }).then((result) => {
        // The share sheet is its own confirmation, so only copies and
        // failures show feedback.
        if (result === "copied") {
          const idle = btn.querySelector(".when-idle");
          const tick = btn.querySelector(".when-copied");
          if (idle === null || tick === null) return;
          idle.classList.add("is-parked");
          tick.classList.remove("is-parked");
          const back = btn.getAttribute("aria-label") ?? pageMsg("share");
          btn.setAttribute("aria-label", pageMsg("copied"));
          window.setTimeout(() => {
            if (!document.contains(btn)) return;
            idle.classList.remove("is-parked");
            tick.classList.add("is-parked");
            btn.setAttribute("aria-label", back);
          }, 2000);
        } else if (result === "failed") {
          btn.setAttribute(
            "aria-label",
            nativeShare ? pageMsg("shareFailed") : pageMsg("copyFailed"),
          );
        }
      }),
    );
  });
}
