import type { Strings } from "../i18n/en";
import { submitCollector } from "../lib/collector-action";
import { pageMessage } from "../lib/page-data";
import { ensureTurnstile, takeTurnstileToken } from "../lib/turnstile-widget";

const mount = "#notify-turnstile-mount";

function notifyMsg(key: keyof Strings["notifyClient"]) {
  return pageMessage("notify-email-form", key);
}

// Each dialog owns its feedback. A delayed copy or fade from the previous
// page must never replace a message on the next one.
function wireStatus(hint: HTMLElement, toast: HTMLElement) {
  const wrap = hint.closest(".status-wrap");
  let toastTimer = 0;
  let fadeTimer = 0;
  let fade: Animation | undefined;

  hint.title = notifyMsg("tapToCopy");
  hint.addEventListener("click", async (event) => {
    if (event.target instanceof HTMLAnchorElement) return;
    const text = hint.textContent?.trim();
    if (!text) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      // Without clipboard access, the text can still be selected.
    }
    if (!toast.isConnected) return;
    window.clearTimeout(toastTimer);
    toast.textContent = notifyMsg(copied ? "copied" : "copyFailed");
    toast.classList.add("show");
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
      toast.textContent = "";
    }, 2500);
  });

  return (message: string | HTMLAnchorElement, sticky = false) => {
    window.clearTimeout(fadeTimer);
    if (fade) {
      fade.onfinish = null;
      fade.cancel();
    }
    hint.replaceChildren(message);
    wrap?.classList.toggle("open", message !== "");
    if (message === "") return;
    fade = hint.animate?.([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      delay: 100,
    });
    if (sticky) return;
    fadeTimer = window.setTimeout(() => {
      wrap?.classList.remove("open");
      fade = hint.animate?.([{ opacity: 1 }, { opacity: 0 }], {
        duration: 150,
      });
      if (!fade) hint.textContent = "";
      else
        fade.onfinish = () => {
          hint.textContent = "";
        };
    }, 5000);
  };
}

function initNotify() {
  const dialog = document.getElementById("notify-dialog");
  if (
    !(dialog instanceof HTMLDialogElement) ||
    dialog.hasAttribute("data-ready")
  )
    return;
  const form = dialog.querySelector("#notify-email-form");
  const input = dialog.querySelector("#notify-email");
  const join = dialog.querySelector('#notify-email-form button[type="submit"]');
  const leave = dialog.querySelector("#notify-email-leave");
  const hint = dialog.querySelector("#notify-status");
  const toast = dialog.querySelector("#notify-toast");
  if (
    !(form instanceof HTMLFormElement) ||
    !(input instanceof HTMLInputElement) ||
    !(join instanceof HTMLButtonElement) ||
    !(leave instanceof HTMLButtonElement) ||
    !(hint instanceof HTMLElement) ||
    !(toast instanceof HTMLElement)
  )
    return;

  const say = wireStatus(hint, toast);
  const setBusy = (busy: boolean) => {
    input.readOnly = busy;
    join.disabled = busy;
    leave.disabled = busy;
  };

  const submit = async (action: "subscribe" | "unsubscribe") => {
    if (input.readOnly) return;
    const joining = action === "subscribe";
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      say(notifyMsg(joining ? "badEmail" : "typeFirst"));
      input.focus();
      return;
    }

    setBusy(true);
    say(notifyMsg(joining ? "joining" : "leaving"), true);
    try {
      // Opening offline may have failed to load the check. Retry on either action.
      ensureTurnstile(mount);
      const turnstileToken = await takeTurnstileToken(mount);
      if (!form.isConnected) return;
      const result = await submitCollector({
        action,
        email,
        turnstileToken,
        locale: form.dataset.locale ?? "en",
      });
      if (!form.isConnected) return;
      switch (result.outcome) {
        case "check": {
          const wired = form
            .querySelector(mount)
            ?.getAttribute("data-turnstile-wired");
          say(notifyMsg(wired === "1" ? "finishCheck" : "failed"));
          return;
        }
        case "invalid":
          say(notifyMsg("badEmail"));
          return;
        case "retry":
          say(notifyMsg("failed"));
          return;
      }
      input.value = "";
      if (result.devConfirmUrl) {
        // The local mock delivers its link in place of an actual email.
        const link = document.createElement("a");
        link.href = result.devConfirmUrl;
        link.textContent = "open the confirm page";
        link.dataset.astroReload = "";
        say(link, true);
      } else {
        say(notifyMsg(joining ? "checkInbox" : "left"));
      }
    } catch {
      say(notifyMsg("failed"));
    } finally {
      setBusy(false);
    }
  };

  input.addEventListener("input", () => say(""));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit("subscribe");
  });
  leave.addEventListener("click", () => void submit("unsubscribe"));

  // A backdrop tap closes the dialog. A drag selection past the card
  // edge also fires a click on the dialog, so keep selected text visible.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && !window.getSelection()?.toString())
      dialog.close();
  });
  // The early opener allows typing while this module loads. Keep the
  // visitor's text and focus, then enable both actions together.
  dialog.addEventListener("notify:open", () => ensureTurnstile(mount));
  if (dialog.open) ensureTurnstile(mount);
  setBusy(false);
  form.querySelector(".form-start")?.remove();
  dialog.setAttribute("data-ready", "");
}

initNotify();
document.addEventListener("astro:page-load", initNotify);
