import { pageMsg, readPageData, say } from "./data";
import { messageLength } from "../../lib/inquiry";

// Keep the outbox and the small widget loader available even if the
// connection disappears before the buyer opens the form.
import {
  type Delivery,
  onInquiryReceipt,
  retryOutbox,
  sendInquiry,
  showInquiryResult,
} from "../../lib/queue";
import {
  ensureTurnstile,
  takeTurnstileToken,
} from "../../lib/turnstile-widget";

type Attempt = {
  id: ReturnType<typeof crypto.randomUUID>;
  data: FormData;
  result: Delivery | "sending";
  show?: () => boolean;
};

// An Astro swap removes the form but keeps its request alive. Keep failed
// notes only in this tab's memory, separate by work and from privacy mail.
const attempts = new Map<string, Attempt>();

function warnOnExit(event: BeforeUnloadEvent) {
  event.preventDefault();
}

function checkFeedback() {
  const mount = document.getElementById("turnstile-mount");
  return pageMsg(
    mount?.dataset.turnstileWired === "1" ? "finishCheck" : "checkUnavailable",
  );
}

/** Turnstile spam check, shared with the collector modal. Each send
 * takes its own single-use token. */
function loadTurnstile() {
  if (navigator.onLine) ensureTurnstile("#turnstile-mount");
}

// The spam check is ~800 KB, so it loads only once someone opens the
// form (or a note saved offline needs a token), never on a plain view.
async function inquiryToken() {
  // Replay obtains a fresh token when the buyer reconnects.
  if (!navigator.onLine) return "";
  loadTurnstile();
  return await takeTurnstileToken("#turnstile-mount");
}

export function initInquiry() {
  // The server backs up inquiries before emailing them. Spam checks
  // are a honeypot field, then Turnstile.
  const formEl = document.getElementById("inquiry-form");
  const form = formEl instanceof HTMLFormElement ? formEl : null;
  // Use the same topic for the heading and submission, including retries.
  const privacy = location.hash === "#inquiry-form";
  if (form !== null && form.dataset.wired !== "1") {
    form.dataset.wired = "1";
    form.querySelector(".form-start")?.remove();
    // Keep pasted text intact so the buyer can choose what to shorten.
    const note = form.querySelector('textarea[name="message"]');
    const counter = form.querySelector("#message-count");
    function checkLength() {
      if (!(note instanceof HTMLTextAreaElement) || counter === null) return;
      const n = messageLength(note.value);
      const max = Number(note.dataset.limit);
      const warning = n > max ? (note.dataset.limitWarning ?? "") : "";
      note.setCustomValidity(warning);
      counter.textContent = warning
        ? `${n} / ${max} · ${warning}`
        : `${n} / ${max}`;
    }
    note?.addEventListener("input", checkLength);
    checkLength();
    const status = document.getElementById("inquiry-status");
    if (status === null) return;
    const fields = form.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement
    >('input[name="name"],input[name="email"],textarea[name="message"]');
    const { slug, title, priceCents, mdPath, labelPath } = readPageData();
    const key = privacy ? "privacy" : labelPath || mdPath;
    const submit = form.querySelector('button[type="submit"]');
    const busy = (value: boolean) => {
      for (const field of fields) field.readOnly = value;
      if (submit instanceof HTMLButtonElement) submit.disabled = value;
    };
    // The same snapshot determines what Send does and which words a receipt
    // confirms. Editing and undoing an edit is still the original note.
    let current: Attempt | undefined;
    const unchanged = (attempt: Attempt) =>
      [...fields].every(
        (field) => field.value === attempt.data.get(field.name),
      );
    // Initial sends, restored requests and background receipts use the
    // same transitions. Only an unchanged delivered note clears the form.
    const show = (failure?: string) => {
      if (!current || !form.isConnected) return false;
      busy(current.result === "sending");
      switch (current.result) {
        case "sending":
          say(status, pageMsg("sending"));
          break;
        case "sent":
          if (!unchanged(current)) say(status, pageMsg("earlierSent"));
          else {
            form.reset();
            checkLength();
            say(status, pageMsg("sent"));
          }
          break;
        case "queued": {
          const message = pageMsg(
            unchanged(current) ? "savedOffline" : "unsentChanges",
          );
          if (status.textContent !== message) say(status, message);
          break;
        }
        case "check":
          say(status, checkFeedback());
          break;
        default:
          say(status, failure ?? pageMsg("failed"));
      }
      return true;
    };
    onInquiryReceipt(status, (id, sent, message) => {
      if (current?.id !== id || current.result !== "queued") return false;
      current.result = sent ? "sent" : "rejected";
      return show(message);
    });
    for (const field of fields) {
      field.addEventListener("input", () => {
        if (!current || current.result === "sending") return;
        if (current.result === "queued") return void show();
        if (current.result === "sent") say(status, pageMsg("unsentChanges"));
        attempts.delete(key);
        current = undefined;
      });
    }
    const follow = (attempt: Attempt) => {
      current = attempt;
      if (attempt.result === "sending") attempt.show = show;
      show();
    };
    busy(false);
    const previous = attempts.get(key);
    if (previous) {
      for (const field of fields)
        field.value = String(previous.data.get(field.name) ?? "");
      checkLength();
      follow(previous);
      const reveal = document.getElementById("inquiry-reveal");
      if (reveal) reveal.dataset.pending = "1";
    }
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (current?.result === "sending") return;
      checkLength();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      if ((data.get("website") ?? "") !== "") return; // honeypot
      if (current?.result === "queued" && unchanged(current)) {
        retryOutbox();
        return;
      }
      const attempt: Attempt = {
        id: crypto.randomUUID(),
        data,
        result: "sending",
      };
      attempts.set(key, attempt);
      follow(attempt);
      window.addEventListener("beforeunload", warnOnExit);
      const subject = privacy
        ? { topic: "privacy" }
        : {
            paintingFile: mdPath,
            labelPath,
            slug,
            paintingTitle: title,
            priceCents,
          };
      const locale = document.getElementById("main")?.dataset.locale ?? "en";
      void sendInquiry(
        {
          ...subject,
          submissionId: attempt.id,
          name: String(data.get("name") ?? ""),
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
          website: "",
          // So she knows which language they read the page in.
          locale,
        },
        key,
        inquiryToken,
      )
        .catch((err) => {
          void import("../../lib/report").then((m) =>
            m.reportError("inquiry.submit_failed", err),
          );
          return "failed" as const;
        })
        .then((result) => {
          attempt.result = result;
          if (result === "sent" || result === "queued") attempts.delete(key);
          if (![...attempts.values()].some((item) => item.result === "sending"))
            window.removeEventListener("beforeunload", warnOnExit);
          if (!attempt.show?.()) showInquiryResult(attempt.id, result);
          delete attempt.show;
        });
    });
  }

  // "Interested?" reveals the form.
  const reveal = document.getElementById("inquiry-reveal");
  if (reveal !== null && form !== null && reveal.dataset.wired !== "1") {
    reveal.dataset.wired = "1";
    const showInquiry = () => {
      form.hidden = false;
      form.classList.add("revealed");
      // Rendered once the form shows, since it mismeasures while hidden.
      loadTurnstile();
      reveal.hidden = true;
    };
    reveal.addEventListener("click", () => {
      showInquiry();
      const name = form.querySelector('input[name="name"]');
      if (name instanceof HTMLInputElement) name.focus();
    });
    // The privacy page links straight to this form. Keep the gallery's
    // normal delivery path, but leave out the purchase prompts.
    if (privacy) {
      const heading = form.querySelector("h2");
      if (heading && form.dataset.privacyTitle)
        heading.textContent = form.dataset.privacyTitle;
      form.querySelector(".ship-note")?.remove();
      form.querySelector("textarea")?.removeAttribute("placeholder");
      showInquiry();
      form.scrollIntoView();
    } else if (reveal.dataset.pending) {
      // The tap can even precede the form in a streamed response.
      if (form.hidden) reveal.click();
      else loadTurnstile();
    }
    delete reveal.dataset.pending;
  }
}
