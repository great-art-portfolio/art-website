import { api, ApiError } from "../../lib/api";
import { errorMessage } from "../../lib/errors";
import { SEARCH_FROM, matchesSearch } from "../../lib/studio-rows";
import { onStudioPage, fadeIn } from "./common";

/** "Oct 1, 2026" from Resend's "2026-10-01 10:00:00.123+00", or "". */
function joinedLabel(raw: string): string {
  // Browsers want "+00:00" where Resend writes "+00".
  const t = Date.parse(raw.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// Filter and page changes replace the rows. Keep outstanding removals on
// this page so Send waits for all of them, and a redraw can't undo a lock.
function audienceControls(send: HTMLButtonElement, people: HTMLElement) {
  const removing = new Set<string>();
  let sending = false;
  const refresh = () => {
    send.disabled = sending || removing.size > 0;
    for (const button of people.querySelectorAll(".list-remove")) {
      if (button instanceof HTMLButtonElement)
        button.disabled = sending || removing.has(button.value);
    }
  };
  return {
    refresh,
    setSending(busy: boolean) {
      sending = busy;
      refresh();
    },
    setRemoving(email: string, busy: boolean) {
      if (busy) removing.add(email);
      else removing.delete(email);
      refresh();
    },
  };
}

// The Email page's list: everyone who gets her emails, a way to add someone
// she met (they get the confirm email), and a quiet Remove on each line.
function wireList(
  people: HTMLElement,
  controls: ReturnType<typeof audienceControls>,
): void {
  const summary = document.getElementById("list-summary");
  const status = document.getElementById("list-status");
  const formEl = document.getElementById("list-add");
  const form = formEl instanceof HTMLFormElement ? formEl : null;
  const inputEl = document.getElementById("list-add-email");
  const input = inputEl instanceof HTMLInputElement ? inputEl : null;
  const searchEl = document.getElementById("list-search");
  const search = searchEl instanceof HTMLInputElement ? searchEl : null;
  const searchWrap = document.getElementById("list-search-wrap");
  if (
    summary === null ||
    status === null ||
    form === null ||
    input === null ||
    people.dataset.wired === "1"
  )
    return;
  people.dataset.wired = "1";
  const say = (msg: string): void => {
    status.textContent = msg;
    fadeIn(status);
  };

  // A list can grow to hundreds: newest first, 10 to a page, with plain
  // Newer / Older controls and where she is ("26–50 of 820"). Search looks
  // through everyone, not just the page drawn.
  const PAGE = 10;
  let all: Awaited<ReturnType<typeof api.listContacts>>["contacts"] = [];
  let page = 0;
  const pager = document.getElementById("list-pager");
  const range = document.getElementById("list-range");
  const newerEl = document.getElementById("list-newer");
  const newer = newerEl instanceof HTMLButtonElement ? newerEl : null;
  const olderEl = document.getElementById("list-older");
  const older = olderEl instanceof HTMLButtonElement ? olderEl : null;

  const row = (c: (typeof all)[number]): HTMLLIElement => {
    const li = document.createElement("li");
    li.dataset.email = c.email;
    li.classList.toggle("off", c.unsubscribed);
    // Addresses stay blurred for privacy (a visitor, a shared screen)
    // until she hovers, tabs to one, or taps it; a second tap hides it.
    const who = document.createElement("button");
    who.type = "button";
    who.className = "who";
    who.textContent = c.email;
    who.title = "Show this address";
    who.setAttribute("aria-pressed", "false");
    // A tap can leave the row hovered and focused. An explicit hide
    // wins until the next deliberate hover or keyboard visit.
    li.addEventListener("mouseenter", () => li.classList.remove("concealed"));
    who.addEventListener("focus", () => li.classList.remove("concealed"));
    who.addEventListener("click", () => {
      const shown = li.classList.toggle("shown");
      li.classList.toggle("concealed", !shown);
      who.setAttribute("aria-pressed", String(shown));
      who.title = shown ? "Hide this address" : "Show this address";
    });
    const when = document.createElement("span");
    when.className = "when";
    const joined = joinedLabel(c.createdAt);
    when.textContent = c.unsubscribed
      ? "unsubscribed"
      : joined === ""
        ? ""
        : `joined ${joined}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "list-remove";
    remove.value = c.email;
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      if (!window.confirm(`Take ${c.email} off your list?`)) return;
      controls.setRemoving(c.email, true);
      api
        .removeContact(c.email)
        .then(() => {
          say(`Removed ${c.email}.`);
          all = all.filter((x) => x.email !== c.email);
          showList();
          void load();
        })
        .catch((err: unknown) => {
          say(`Couldn't remove them: ${errorMessage(err)}`);
        })
        .finally(() => controls.setRemoving(c.email, false));
    });
    li.appendChild(who);
    li.appendChild(when);
    li.appendChild(remove);
    return li;
  };

  let emptySearchShown = false;
  const draw = (): void => {
    if (searchWrap !== null) searchWrap.hidden = all.length < SEARCH_FROM;
    if (all.length < SEARCH_FROM && search?.value) {
      search.value = "";
      page = 0;
    }
    const q = search?.value ?? "";
    const matches = all.filter((c) => matchesSearch(c.email, q));
    const pages = Math.max(1, Math.ceil(matches.length / PAGE));
    page = Math.min(page, pages - 1);
    const start = page * PAGE;
    const slice = matches.slice(start, start + PAGE);
    people.replaceChildren(...slice.map(row));
    controls.refresh();
    if (pager !== null) pager.hidden = matches.length <= PAGE;
    if (range !== null)
      range.textContent = `${start + 1}–${start + slice.length} of ${matches.length}`;
    if (newer !== null) newer.disabled = page === 0;
    if (older !== null) older.disabled = page >= pages - 1;
    if (q !== "" && matches.length === 0) {
      emptySearchShown = true;
      say(`Nobody on your list matches "${q}".`);
    } else if (emptySearchShown) {
      emptySearchShown = false;
      status.textContent = "";
    }
  };
  const turn = (by: number): void => {
    page += by;
    draw();
    // Keep her place: the top of the list, not wherever the button was.
    people.scrollIntoView({ block: "nearest" });
  };
  search?.addEventListener("input", () => {
    page = 0;
    draw();
  });
  newer?.addEventListener("click", () => turn(-1));
  older?.addEventListener("click", () => turn(1));

  // Keep the count in step with the rows even while the refresh is in flight.
  const showList = () => {
    const off = all.filter((contact) => contact.unsubscribed).length;
    const total = all.length - off;
    summary.textContent =
      all.length === 0
        ? "Nobody yet. People join from the Notify me box on the site, or you can add someone below."
        : `${total === 1 ? "1 person gets" : `${total} people get`} your emails` +
          (off > 0 ? `, and ${off} unsubscribed.` : ".") +
          (total >= 900 ? " You're close to the free plan's 1,000." : "");
    draw();
  };

  // Each removal starts a refresh. Only the newest snapshot can replace
  // the rows or count, including when an earlier read fails late.
  let generation = 0;
  const load = async (): Promise<void> => {
    const current = ++generation;
    let data: Awaited<ReturnType<typeof api.listContacts>>;
    try {
      data = await api.listContacts();
    } catch (err) {
      if (current !== generation) return;
      summary.textContent = `Couldn't load the list: ${errorMessage(err)}`;
      return;
    }
    if (current !== generation) return;
    // Newest first; Resend's dates sort as text.
    all = [...data.contacts].sort((x, y) =>
      y.createdAt.localeCompare(x.createdAt),
    );
    showList();
  };

  input.addEventListener("input", () => {
    status.textContent = "";
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (input.readOnly) return;
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      say("That email doesn't look right — check it and try again.");
      input.focus();
      return;
    }
    const btnEl = document.getElementById("list-add-send");
    const btn = btnEl instanceof HTMLButtonElement ? btnEl : null;
    if (btn !== null) btn.disabled = true;
    input.readOnly = true;
    say("Sending…");
    api
      .inviteContact(email)
      .then((r) => {
        if (!r.already && !r.emailed) {
          say(
            `Couldn't send the invite to ${email} just now. Try again in a few minutes.`,
          );
          return;
        }
        input.value = "";
        say(
          r.already
            ? `${email} is already on your list.`
            : `Sent. ${email} joins when they tap the link in that email.`,
        );
      })
      .catch((err: unknown) => {
        say(`Couldn't send it: ${errorMessage(err)}`);
      })
      .finally(() => {
        input.readOnly = false;
        if (btn !== null) btn.disabled = false;
      });
  });

  void load();
}

// The subscriber count, confirmation and receipt all belong to the exact
// words on the screen when she pressed Send.
function wireBroadcast(
  btn: HTMLButtonElement,
  controls: ReturnType<typeof audienceControls>,
): void {
  const status = document.getElementById("email-status");
  const subject = document.getElementById("email-subject");
  const body = document.getElementById("email-body");
  if (
    !status ||
    !(subject instanceof HTMLInputElement) ||
    !(body instanceof HTMLTextAreaElement) ||
    btn.dataset.wired
  )
    return;
  btn.dataset.wired = "1";
  const busy = (sending: boolean) => {
    controls.setSending(sending);
    subject.readOnly = body.readOnly = sending;
  };
  const clearReceipt = () => {
    if (!subject.readOnly) status.textContent = "";
  };
  subject.addEventListener("input", clearReceipt);
  body.addEventListener("input", clearReceipt);
  btn.addEventListener("click", async () => {
    if (btn.disabled) return;
    const copy = readEmailCopy();
    busy(true);
    status.textContent = "Checking your email list…";
    fadeIn(status);
    try {
      const total = await api.emailSubscriberCount();
      if (!btn.isConnected) return;
      if (total === 0) {
        status.textContent = "Nobody to email yet — no addresses subscribed.";
        return;
      }
      const question =
        total === null
          ? "Couldn't load the subscriber count — send anyway?"
          : `This will email ${total} ${total === 1 ? "subscriber" : "subscribers"}. Are you sure?`;
      if (!window.confirm(question)) {
        status.textContent = "";
        return;
      }
      status.textContent = "Sending…";
      const r = await api.sendCollectorEmail(copy, total);
      if (!btn.isConnected) return;
      if (r.failed) {
        status.textContent =
          "Couldn't send the email just now. Try again in a few minutes.";
      } else if (r.emailTotal === 0) {
        status.textContent = "Nobody to email yet — no addresses subscribed.";
      } else if (r.repeat) {
        status.textContent = "Already emailed. No second copy was sent.";
      } else if (r.emailed) {
        status.textContent = `Emailed ${r.emailTotal === 1 ? "1 subscriber" : `${r.emailTotal} subscribers`}.`;
      } else {
        status.textContent =
          "The email list isn't set up yet — try again later.";
      }
      fadeIn(status);
    } catch (err) {
      if (status.isConnected) {
        status.textContent =
          err instanceof ApiError
            ? err.message
            : "Couldn't confirm delivery. Try again with the same words to check this send.";
        fadeIn(status);
      }
    } finally {
      busy(false);
    }
  });
}

// A blank field sends the standard text. Resolve it before calculating
// the retry ID so a reload with the prefilled words is the same send.
function readEmailCopy(): { subject: string; body: string } {
  const subjectEl = document.getElementById("email-subject");
  const bodyEl = document.getElementById("email-body");
  const subject =
    subjectEl instanceof HTMLInputElement
      ? subjectEl.value.trim() || subjectEl.defaultValue
      : "";
  const body =
    bodyEl instanceof HTMLTextAreaElement
      ? bodyEl.value.trim() || bodyEl.defaultValue
      : "";
  return { subject, body };
}

// The email preview is rendered by the server from the same template as the
// real send. Typing refetches it after a short debounce. A failed load
// leaves the fallback text.
function wireEmailPreview(): void {
  const boxEl = document.getElementById("email-preview");
  if (!(boxEl instanceof HTMLElement)) return;
  const subjectEl = document.getElementById("email-preview-subject");
  const bodyEl = document.getElementById("email-preview-body");
  const fallbackEl = document.getElementById("email-preview-fallback");
  if (
    !(subjectEl instanceof HTMLElement) ||
    !(bodyEl instanceof HTMLElement) ||
    !(fallbackEl instanceof HTMLElement)
  )
    return;
  let timer: number | null = null;
  let previewGen = 0;
  const clearPreview = () => {
    boxEl.hidden = true;
    subjectEl.textContent = "";
    if (bodyEl instanceof HTMLIFrameElement) bodyEl.removeAttribute("srcdoc");
  };
  const paint = (
    preview: { subject: string; text: string; html: string } | null,
  ): void => {
    if (preview === null || !(bodyEl instanceof HTMLIFrameElement)) {
      clearPreview();
      fallbackEl.hidden = false;
      return;
    }
    subjectEl.textContent = preview.subject;
    // The frame fits the email, with no empty band under it. Scripts stay
    // off in the sandbox; same-origin only lets the page read its height.
    if (bodyEl.dataset.fitWired !== "1") {
      bodyEl.dataset.fitWired = "1";
      bodyEl.addEventListener("load", () => {
        const doc = bodyEl.contentDocument;
        if (doc === null) return;
        // A document is never measured shorter than its frame, so shrink
        // the frame first, then fit it to what's inside.
        bodyEl.style.height = "1px";
        bodyEl.style.height = `${doc.documentElement.scrollHeight + 4}px`;
      });
    }
    // Resend replaces the unsubscribe placeholder at send time, so show a
    // readable stand-in. The iframe is sandboxed from the page.
    bodyEl.srcdoc = preview.html.replace(
      "{{{RESEND_UNSUBSCRIBE_URL}}}",
      "(unsubscribe link added automatically)",
    );
    fallbackEl.hidden = true;
    boxEl.hidden = false;
    fadeIn(boxEl);
  };
  const refresh = (): void => {
    const gen = ++previewGen;
    void api.emailPreview(readEmailCopy()).then((preview) => {
      if (gen !== previewGen || !boxEl.isConnected) return;
      paint(preview);
    });
  };
  refresh();
  for (const id of ["email-subject", "email-body"]) {
    const fieldEl = document.getElementById(id);
    const field =
      fieldEl instanceof HTMLInputElement ||
      fieldEl instanceof HTMLTextAreaElement
        ? fieldEl
        : null;
    if (field !== null && field.dataset.previewWired !== "1") {
      field.dataset.previewWired = "1";
      field.addEventListener("input", () => {
        if (timer !== null) window.clearTimeout(timer);
        // An older response can arrive during the debounce itself.
        previewGen++;
        clearPreview();
        fallbackEl.hidden = true;
        timer = window.setTimeout(refresh, 300);
      });
    }
  }
}

onStudioPage("sec-email", () => {
  const btn = document.getElementById("email-send");
  const people = document.getElementById("list-people");
  if (!(btn instanceof HTMLButtonElement) || !people) return;
  const controls = audienceControls(btn, people);
  wireBroadcast(btn, controls);
  wireList(people, controls);
  wireEmailPreview();
});
