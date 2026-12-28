import { pageMsg, readPageData, say } from "./data";
import { messageLength } from "../../lib/inquiry";

// Keep the outbox and the small widget loader available even if the
// connection disappears before the buyer opens the form.
import { queuePost } from "../../lib/queue";
import {
  ensureTurnstile,
  takeTurnstileToken,
} from "../../lib/turnstile-widget";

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
    const fields = form.querySelectorAll(
      'input[name="name"],input[name="email"],textarea[name="message"]',
    );
    // A queued copy keeps the words and contact details from submission.
    // A receipt for it must never confirm later edits to the form.
    for (const field of fields) {
      field.addEventListener("input", () => {
        if (status.dataset.edited) return;
        if (status.dataset.queued) {
          status.dataset.edited = pageMsg("earlierSent");
        } else if (!status.dataset.delivered) return;
        delete status.dataset.delivered;
        say(status, pageMsg("unsentChanges"));
      });
    }
    let sending = false;
    const submitEl = form.querySelector('button[type="submit"]');
    const submitBtn = submitEl instanceof HTMLButtonElement ? submitEl : null;
    if (submitBtn) submitBtn.disabled = false;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (sending) return;
      checkLength();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      if ((data.get("website") ?? "") !== "") return; // honeypot
      sending = true;
      const queueId = crypto.randomUUID();
      delete status.dataset.queued;
      delete status.dataset.edited;
      delete status.dataset.delivered;
      // Hold the exact words and contact details the buyer submitted.
      for (const field of fields) field.setAttribute("readonly", "");
      if (submitBtn !== null) submitBtn.disabled = true;
      say(status, pageMsg("sending"));
      // The file stays with the work even when another painting takes
      // its old title before a queued inquiry gets through.
      const { slug, title, priceCents, mdPath, labelPath } = readPageData();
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
      void inquiryToken()
        .then((turnstileToken) =>
          queuePost(
            "/api/inquiries",
            {
              ...subject,
              submissionId: queueId,
              name: String(data.get("name") ?? ""),
              email: String(data.get("email") ?? ""),
              message: String(data.get("message") ?? ""),
              website: "",
              turnstileToken,
              // So she knows which language they read the page in.
              locale,
            },
            queueId,
          ).then((result) => {
            if (result === "queued") status.dataset.queued = queueId;
            say(
              status,
              result === "sent"
                ? pageMsg("sent")
                : result === "queued"
                  ? pageMsg("savedOffline")
                  : result === "check"
                    ? pageMsg("finishCheck")
                    : pageMsg("failed"),
            );
            if (result === "sent") {
              status.dataset.delivered = "1";
              form.reset();
              checkLength();
            }
          }),
        )
        .catch((err) => {
          // A broken spam check mustn't leave "Sending…" up forever.
          say(status, pageMsg("failed"));
          void import("../../lib/report").then((m) =>
            m.reportError("inquiry.submit_failed", err),
          );
        })
        .finally(() => {
          sending = false;
          for (const field of fields) field.removeAttribute("readonly");
          if (submitBtn !== null && submitBtn.isConnected) {
            submitBtn.disabled = false;
          }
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
