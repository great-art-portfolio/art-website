import type { Strings } from "../i18n/en";
import { pageMessage } from "../lib/page-data";

function notifyMsg(key: keyof Strings["notifyClient"]) {
  return pageMessage("notify-email-form", key);
}
// View Transitions keep this script alive across navigations, so
// elements are looked up on each use. Wiring runs immediately and on
// astro:page-load, guarded against wiring the same DOM twice.
// Spam check, shared with the inquiry form via lib/turnstile-widget.
// Tokens are single-use, so Join and Leave each take their own.
function loadNotifyTurnstile() {
  void import("../lib/turnstile-widget").then(({ ensureTurnstile }) =>
    ensureTurnstile("#notify-turnstile-mount"),
  );
}

async function notifyToken() {
  const { takeTurnstileToken } = await import("../lib/turnstile-widget");
  return await takeTurnstileToken("#notify-turnstile-mount");
}

// Shows a status message that fades in and later out. The fade is
// opacity-only so reduced motion keeps it. A counter skips a stale
// fade-out when a newer message arrives. Sticky messages stay until
// replaced.
function notifySay(el: HTMLElement, msg: string, sticky = false) {
  const n = Number(el.dataset.say ?? "0") + 1;
  el.dataset.say = String(n);
  el.textContent = msg;
  const wrap = el instanceof HTMLElement ? el.closest(".status-wrap") : null;
  if (wrap !== null) wrap.classList.toggle("open", msg !== "");
  if (typeof el.animate === "function" && msg !== "") {
    // Delayed until the wrapper has unfolded.
    el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      delay: 100,
    });
  }
  if (!sticky && msg !== "") {
    window.setTimeout(() => {
      if (el.dataset.say === String(n)) notifyUnsay(el);
    }, 5000);
  }
}
function notifyUnsay(el: HTMLElement) {
  const n = Number(el.dataset.say ?? "0") + 1;
  el.dataset.say = String(n);
  const wrap = el instanceof HTMLElement ? el.closest(".status-wrap") : null;
  if (wrap !== null) wrap.classList.remove("open");
  if (el.textContent === "" || typeof el.animate !== "function") {
    el.textContent = "";
    return;
  }
  const out = el.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 150,
  });
  out.onfinish = () => {
    if (el.dataset.say === String(n)) el.textContent = "";
  };
}

function openNotify() {
  const dlgEl = document.getElementById("notify-dialog");
  const dlg = dlgEl instanceof HTMLDialogElement ? dlgEl : null;
  if (dlg === null) return;
  if (!dlg.open) {
    if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.setAttribute("open", "");
  }
  wireNotifyEmail();
  // Render Turnstile on open, since it mismeasures inside a hidden
  // modal. Repeat calls do nothing.
  loadNotifyTurnstile();
  const closeEl = document.getElementById("notify-close");
  const closeBtn = closeEl instanceof HTMLButtonElement ? closeEl : null;
  if (closeBtn !== null) closeBtn.focus();
}

// Email signup works in every browser. It uses Cloudflare Turnstile
// when configured, shared with the inquiry form.
function wireNotifyEmail() {
  const formEl = document.getElementById("notify-email-form");
  const form = formEl instanceof HTMLFormElement ? formEl : null;
  const inputEl = document.getElementById("notify-email");
  const input = inputEl instanceof HTMLInputElement ? inputEl : null;
  const hint = document.getElementById("notify-status");
  if (form === null || input === null || hint === null) return;
  if (form.dataset.wired === "1") return;
  form.dataset.wired = "1";
  // Marks the box as answering, for tests and anything waiting on it.
  document.getElementById("notify-dialog")?.setAttribute("data-ready", "");
  const leaveEl = document.getElementById("notify-email-leave");
  const leave = leaveEl instanceof HTMLButtonElement ? leaveEl : null;
  const submitEl = form.querySelector('button[type="submit"]');
  const submitBtn = submitEl instanceof HTMLButtonElement ? submitEl : null;
  let busy = false;
  const setBusy = (next = false) => {
    busy = next;
    input.readOnly = next;
    if (submitBtn !== null) submitBtn.disabled = next;
    if (leave !== null) leave.disabled = next;
  };
  input.addEventListener("input", () => notifySay(hint, ""));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      notifySay(hint, notifyMsg("badEmail"));
      input.focus();
      return;
    }
    setBusy(true);
    notifySay(hint, notifyMsg("joining"));
    notifyToken()
      .then((turnstileToken) =>
        fetch("/api/collectors", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            turnstileToken,
            // The confirm email and its page come in this language.
            locale: formEl?.dataset.locale ?? "en",
          }),
        }),
      )
      .then(async (res) => {
        if (res.ok) {
          const d = await res.json();
          if (
            !d ||
            typeof d !== "object" ||
            ("emailed" in d && d.emailed === false)
          ) {
            notifySay(hint, notifyMsg("failed"));
            return;
          }
          input.value = "";
          if (
            "devConfirmUrl" in d &&
            typeof d.devConfirmUrl === "string" &&
            d.devConfirmUrl !== ""
          ) {
            // Dev mock list only. Show the confirm link so the
            // loop can be finished locally. notifySay animates
            // the wrapper in, then the text is replaced with the
            // link. It's sticky so it doesn't fade before use.
            notifySay(hint, "open the confirm page", true);
            hint.textContent = "";
            const go = document.createElement("a");
            go.href = d.devConfirmUrl;
            go.textContent = "open the confirm page";
            go.dataset.astroReload = "";
            go.addEventListener("click", (e) => {
              e.stopPropagation();
            });
            hint.appendChild(go);
          } else {
            notifySay(hint, notifyMsg("checkInbox"));
          }
        } else if (res.status === 403) {
          notifySay(hint, notifyMsg("finishCheck"));
        } else if (res.status === 400) {
          notifySay(hint, notifyMsg("badEmail"));
        } else {
          notifySay(hint, notifyMsg("failed"));
        }
      })
      .catch(() => {
        notifySay(hint, notifyMsg("failed"));
      })
      .finally(() => {
        setBusy(false);
      });
  });
  // Leaving by typed address needs the spam check too (an emailed
  // link carries its own proof instead). The reply is the same
  // whether or not the address was on the list.
  if (leave !== null) {
    leave.addEventListener("click", () => {
      if (busy) return;
      const email = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        notifySay(hint, notifyMsg("typeFirst"));
        input.focus();
        return;
      }
      setBusy(true);
      notifySay(hint, notifyMsg("leaving"));
      notifyToken()
        .then((turnstileToken) =>
          fetch("/api/collectors", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "unsubscribe",
              email,
              turnstileToken,
              locale: formEl?.dataset.locale ?? "en",
            }),
          }),
        )
        .then((res) => {
          if (res.ok) {
            notifySay(hint, notifyMsg("left"));
            input.value = "";
          } else if (res.status === 403) {
            notifySay(hint, notifyMsg("finishCheck"));
          } else {
            notifySay(hint, notifyMsg("failed"));
          }
        })
        .catch(() => {
          notifySay(hint, notifyMsg("failed"));
        })
        .finally(() => {
          setBusy(false);
        });
    });
  }
}

// Toast for the signup card, used for copy confirmations so they
// don't overwrite the status line.
let notifyToastTimer = 0;
function notifyToast(msg: string) {
  const toastEl = document.getElementById("notify-toast");
  const toast = toastEl instanceof HTMLElement ? toastEl : null;
  if (toast === null) return;
  window.clearTimeout(notifyToastTimer);
  toast.textContent = msg;
  toast.classList.add("show");
  notifyToastTimer = window.setTimeout(() => {
    toast.classList.remove("show");
    toast.textContent = "";
  }, 2500);
}
// Copies the status line and confirms with a toast. The Clipboard API
// needs a secure context. Without it, the text can still be selected.
function copyNotifyStatus(hint: HTMLElement) {
  const text = (hint.textContent ?? "").trim();
  if (text === "") return;
  if (
    typeof navigator.clipboard === "undefined" ||
    typeof navigator.clipboard.writeText !== "function"
  ) {
    notifyToast(notifyMsg("copyFailed"));
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => notifyToast(notifyMsg("copied")),
    () => notifyToast(notifyMsg("copyFailed")),
  );
}

function initNotify() {
  const navEl = document.getElementById("notify-nav");
  const nav = navEl instanceof HTMLButtonElement ? navEl : null;
  if (nav !== null && nav.dataset.wired !== "1") {
    nav.dataset.wired = "1";
    nav.addEventListener("click", () => {
      openNotify();
    });
  }
  const heroEl = document.getElementById("notify-hero");
  const hero = heroEl instanceof HTMLButtonElement ? heroEl : null;
  if (hero !== null && hero.dataset.wired !== "1") {
    hero.dataset.wired = "1";
    hero.addEventListener("click", () => {
      openNotify();
    });
  }
  const dlgEl = document.getElementById("notify-dialog");
  const dlg = dlgEl instanceof HTMLDialogElement ? dlgEl : null;
  if (dlg !== null && dlg.dataset.wired !== "1") {
    dlg.dataset.wired = "1";
    // A backdrop tap closes the modal. A text selection dragged past
    // the card edge also fires a click on the dialog, so ignore clicks
    // while text is selected.
    dlg.addEventListener("click", (e) => {
      if (e.target !== dlg) return;
      const sel = window.getSelection();
      if (sel !== null && sel.toString() !== "") return;
      dlg.close();
    });
    // Selecting text by hand is fiddly in the card, so a tap copies it.
    const hintEl = document.getElementById("notify-status");
    const hint = hintEl instanceof HTMLElement ? hintEl : null;
    if (hint !== null && hint.dataset.copyWired !== "1") {
      hint.dataset.copyWired = "1";
      hint.title = notifyMsg("tapToCopy");
      hint.addEventListener("click", () => {
        copyNotifyStatus(hint);
      });
    }
  }
  // Cloudflare's spam check waits for the box to open.
  if (dlg !== null) wireNotifyEmail();
}

initNotify();
if (window.__notifyWired !== true) {
  window.__notifyWired = true;
  document.addEventListener("astro:page-load", initNotify);
}
