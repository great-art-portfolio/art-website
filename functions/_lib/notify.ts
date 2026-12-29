import { formatDimensions } from "../../src/lib/dims";
import { formatPriceCAD } from "../../src/lib/money";
import { t } from "../../src/i18n/strings";
import { localeInfo, type Locale } from "../../src/i18n/locales";
import type { AppEnv } from "./env";
import { logEvent } from "./log";

/**
 * Email and inquiry notifications.
 *
 * One-to-one mail (inquiries, confirmations, goodbyes) is sent as
 * transactional email. New-painting broadcasts go to a Resend segment
 * through the Broadcasts API. Inquiry phone alerts use Pushover and are
 * optional.
 */

export type InquiryAlert = {
  buyerName: string;
  buyerEmail: string;
  message: string;
  /** The language they read the site in. */
  locale?: Locale | undefined;
} & (
  | { topic: "privacy" }
  | { topic: "painting"; paintingTitle: string; priceCents: number }
);

export interface NotifyResult {
  emailed: boolean;
  pushed: boolean;
}

/** Inbox for buyer inquiries and broadcast replies. */
export function artistInbox(env: AppEnv): string {
  return env.ARTIST_INBOX ?? "";
}

/**
 * The artist's sending address. Falls back to the Resend onboarding
 * identity, which can only deliver to the Resend account email.
 */
export function artistSender(env: AppEnv): string {
  return env.ARTIST_SENDER !== undefined && env.ARTIST_SENDER.trim() !== ""
    ? env.ARTIST_SENDER
    : "Gallery <onboarding@resend.dev>";
}

/**
 * Composes the inquiry email as plain text. Email copy lives in this module,
 * separate from delivery, and unit tests pin the wording.
 */
export function inquiryEmail(alert: InquiryAlert): {
  subject: string;
  text: string;
} {
  const privacy = alert.topic === "privacy";
  const sender = `${alert.buyerName} (${alert.buyerEmail})`;
  return {
    subject: privacy
      ? "New privacy question"
      : `New message about "${alert.paintingTitle}"`,
    text: [
      privacy
        ? `${sender} sent a question about privacy.`
        : `${sender} sent a message about "${alert.paintingTitle}".`,
      ...(!privacy && alert.priceCents > 0
        ? [`Price: ${formatPriceCAD(alert.priceCents)}`]
        : []),
      // So she can answer in their language, or knows to expect it.
      ...(alert.locale !== undefined && alert.locale !== "en"
        ? [`They read your site in ${localeInfo(alert.locale).english}.`]
        : []),
      "",
      alert.message === "" ? "(No message)" : alert.message,
    ].join("\n"),
  };
}

export function confirmEmail(
  confirmUrl: string,
  locale: Locale = "en",
): {
  subject: string;
  text: string;
} {
  const e = t(locale).emails;
  return { subject: e.confirmSubject, text: e.confirm(confirmUrl) };
}

/** Sent when an address already on the list joins again. The page answers
 * "check your inbox" either way, so it never says who is subscribed. */
export function alreadyEmail(locale: Locale = "en"): {
  subject: string;
  text: string;
} {
  const e = t(locale).emails;
  return { subject: e.alreadySubject, text: e.already };
}

export function goodbyeEmail(locale: Locale = "en"): {
  subject: string;
  text: string;
} {
  const e = t(locale).emails;
  return { subject: e.goodbyeSubject, text: e.goodbye };
}

export async function sendInquiryNotifications(
  env: AppEnv,
  alert: InquiryAlert,
): Promise<NotifyResult> {
  const { subject, text } = inquiryEmail(alert);

  const [emailed, pushed] = await Promise.all([
    sendSiteEmail(env, {
      to: [artistInbox(env)],
      // Replies go straight to the buyer.
      replyTo: alert.buyerEmail,
      subject,
      text,
    }).catch(async (err: unknown) => {
      await logEvent(env, {
        event: "inquiry.email_threw",
        message: "Emailing an inquiry threw",
        err,
      });
      return false;
    }),
    sendPush(env, subject, text).catch(async (err: unknown) => {
      await logEvent(env, {
        event: "inquiry.push_threw",
        message: "The inquiry push alert threw",
        err,
      });
      return false;
    }),
  ]);
  return { emailed, pushed };
}

export interface SiteEmail {
  to: string[];
  replyTo?: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
}

export function resendHeaders(env: AppEnv): Record<string, string> {
  return {
    Authorization: `Bearer ${env.RESEND_API_KEY ?? ""}`,
    "Content-Type": "application/json",
  };
}

/** The Resend segment holding the new-painting list. Empty disables the
 * list. */
export function segmentId(env: AppEnv): string {
  return env.RESEND_SEGMENT_ID ?? "";
}

/** Resend's test addresses at resend.dev (delivered@, bounced@, and so on,
 * with +labels allowed). They exercise the real API without affecting
 * sender reputation, so dev may send to them when a key is present.
 * Resend rejects example.com addresses with a 422. */
export function isResendTestAddress(email: string): boolean {
  return /^[A-Za-z0-9._%+-]+@resend\.dev$/i.test(email.trim());
}

/** Sends one email through Resend. All site email goes through here. */
export async function sendSiteEmail(
  env: AppEnv,
  mail: SiteEmail,
): Promise<boolean> {
  if (env.RESEND_API_KEY === undefined || env.RESEND_API_KEY === "")
    return false;
  if (mail.to.some((t) => t === "")) return false;
  if (mail.to.length === 0) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: resendHeaders(env),
    body: JSON.stringify({
      from: artistSender(env),
      to: mail.to,
      reply_to:
        mail.replyTo !== undefined && mail.replyTo.trim() !== ""
          ? mail.replyTo
          : undefined,
      headers: mail.headers ?? undefined,
      subject: mail.subject,
      text: mail.text,
    }),
  });
  if (!res.ok)
    await logEvent(env, {
      event: "email.resend_refused",
      message: `Resend answered ${res.status}`,
      detail: {
        status: res.status,
        answer: (await res.text().catch(() => "")).slice(0, 500),
        subject: mail.subject.slice(0, 120),
      },
    });
  return res.ok;
}

export interface SegmentContact {
  email: string;
  /** Unsubscribed through an email's own link; broadcasts skip them. */
  unsubscribed: boolean;
  /** When they joined, as Resend reports it ("" when missing). */
  createdAt: string;
}

/** Contacts per page; Resend's maximum. */
const CONTACTS_PAGE = 100;

/** Resend allows a few requests a second. A 429 waits as long as it asks
 * (a second by default, at most 5) and tries again, up to 3 times, so a
 * long list is read slowly rather than not at all. */
async function fetchPaced(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(url, init);
    if (res.status !== 429 || attempt >= 3) return res;
    const wait = Number(res.headers.get("retry-after"));
    const ms =
      Number.isFinite(wait) && wait > 0 ? Math.min(wait, 5) * 1000 : 1000;
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/** All contacts on the segment, paged 100 at a time. Empty when
 * unconfigured. Throws (after logging) when the list can't be read, so a
 * failure never passes for an empty list. */
export async function listSegmentContacts(
  env: AppEnv,
): Promise<SegmentContact[]> {
  const seg = segmentId(env);
  if (env.RESEND_API_KEY === undefined || env.RESEND_API_KEY === "") {
    return [];
  }
  if (seg === "") return [];
  const out: SegmentContact[] = [];
  try {
    let after = "";
    // A Worker call allows about 50 outbound requests: 40 pages is 4,000
    // people, four times the free plan's 1,000.
    for (let page = 0; page < 40; page += 1) {
      const query = `limit=${CONTACTS_PAGE}${after === "" ? "" : `&after=${encodeURIComponent(after)}`}`;
      const res = await fetchPaced(
        `https://api.resend.com/segments/${encodeURIComponent(seg)}/contacts?${query}`,
        { headers: resendHeaders(env) },
      );
      if (!res.ok) {
        await logEvent(env, {
          event: "list.read_refused",
          message: `Resend answered ${res.status} to a list read`,
          detail: {
            status: res.status,
            answer: (await res.text().catch(() => "")).slice(0, 500),
          },
        });
        // Not an empty list: callers must tell "nobody" from "couldn't read".
        throw new Error(
          `The email list couldn't be read (Resend ${res.status})`,
        );
      }
      const body = (await res.json()) as {
        data?: Array<{
          id?: unknown;
          email?: unknown;
          unsubscribed?: unknown;
          created_at?: unknown;
        }>;
        has_more?: unknown;
      };
      if (!Array.isArray(body.data)) throw new Error("Missing subscriber list");
      for (const c of body.data) {
        if (typeof c.email !== "string") continue;
        out.push({
          email: c.email,
          unsubscribed: c.unsubscribed === true,
          createdAt: typeof c.created_at === "string" ? c.created_at : "",
        });
      }
      const last = body.data.at(-1);
      if (body.has_more !== true) return out;
      if (!last?.id || typeof last.id !== "string" || last.id === after)
        throw new Error("Incomplete subscriber page");
      after = last.id;
    }
    throw new Error("Incomplete subscriber list");
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith("The email list")))
      await logEvent(env, {
        event: "list.read_threw",
        message: "Reading the email list threw",
        err,
      });
    throw err;
  }
}

/** How many people a broadcast reaches: unsubscribed contacts are
 * skipped. */
export async function countSegmentContacts(env: AppEnv): Promise<number> {
  return (await listSegmentContacts(env)).filter((c) => !c.unsubscribed).length;
}

/** True when the address is already subscribed, so rejoining sends
 * nothing. */
export async function isConfirmedContact(
  env: AppEnv,
  email: string,
): Promise<boolean> {
  const needle = email.trim().toLowerCase();
  return (await listSegmentContacts(env)).some(
    (c) => c.email.trim().toLowerCase() === needle && !c.unsubscribed,
  );
}

/** Broadcast subject and body are trimmed and truncated to these limits
 * rather than rejected. Blank fields fall back to the standard text. */
export const MAX_BROADCAST_SUBJECT = 200;
export const MAX_BROADCAST_BODY = 2000;

export function cleanBroadcastSubject(value: unknown): string {
  return typeof value === "string"
    ? value.trim().slice(0, MAX_BROADCAST_SUBJECT)
    : "";
}

export function cleanBroadcastBody(value: unknown): string {
  return typeof value === "string"
    ? value.trim().slice(0, MAX_BROADCAST_BODY)
    : "";
}

/** The standard broadcast text. The sign-off and unsubscribe link are added
 * by the composer below rather than being editable, so every send has
 * them. */
export function broadcastDefaults(site: string): {
  subject: string;
  body: string;
} {
  return {
    subject: "New painting at Barbara Straka's studio",
    body: `A new painting is hung in the gallery — come look: ${site}`,
  };
}

/** Fills blank draft fields from the standard text. */
export function resolveBroadcastCopy(
  site: string,
  subject: unknown,
  body: unknown,
): { subject: string; body: string } {
  const defaults = broadcastDefaults(site);
  const cleanSubject = cleanBroadcastSubject(subject);
  const cleanBody = cleanBroadcastBody(body);
  return {
    subject: cleanSubject === "" ? defaults.subject : cleanSubject,
    body: cleanBody === "" ? defaults.body : cleanBody,
  };
}

/** Escapes text for the HTML body so it can't break or inject markup. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Builds the broadcast email for the whole segment, with Resend's
 * unsubscribe placeholder. The text part is plain. The HTML part uses the
 * gallery's colors, shows the subject as a headline, and keeps line
 * breaks. Subject and body must already be cleaned. The sign-off and
 * unsubscribe are fixed, not taken from input. */
export function segmentBroadcastEmail(
  site: string,
  subject: unknown = "",
  body: unknown = "",
): {
  subject: string;
  text: string;
  html: string;
} {
  const copy = resolveBroadcastCopy(site, subject, body);
  const text = [
    copy.body,
    "",
    "— Barbara",
    "",
    "Tired of these? Unsubscribe here:",
    "",
    "{{{RESEND_UNSUBSCRIBE_URL}}}",
  ].join("\n");
  const paras = copy.body
    .split("\n")
    .map((line) => escapeHtml(line))
    .join("<br>");
  const html = [
    '<!doctype html><html><body style="margin:0;padding:0;background-color:#f4eee1;">',
    "<div style=\"max-width:560px;margin:0 auto;padding:32px 20px;font-family:Georgia,'Times New Roman',serif;color:#2b2721;\">",
    `<h1 style="font-size:26px;font-weight:normal;margin:0 0 16px;">${escapeHtml(copy.subject)}</h1>`,
    `<p style="font-size:16px;line-height:1.6;margin:0 0 16px;">${paras}</p>`,
    '<p style="font-size:16px;margin:0 0 24px;">— Barbara</p>',
    '<hr style="border:none;border-top:1px solid #d8cdb8;margin:0 0 16px;" />',
    '<p style="font-size:13px;color:#6b6257;margin:0;">Tired of these? <a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#a44a24;">Unsubscribe here</a></p>',
    "</div></body></html>",
  ].join("");
  return { subject: copy.subject, text, html };
}

/** One painting, as the new-painting email shows it. */
export interface PaintingAlert {
  slug: string;
  labelPath: string;
  title: string;
  priceCents: number;
  sold: boolean;
  medium: string;
  widthIn: number | null;
  heightIn: number | null;
  depthIn: number | null;
  /** Her description, as written on the painting page. */
  description: string;
  alt: string;
}

export interface BroadcastMail {
  subject: string;
  text: string;
  html: string;
}

/** Her description for the email: paragraphs kept, cut at a sentence
 * once it runs past `max` characters. */
export function emailDescription(text: string, max = 600): string[] {
  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p !== "");
  const out: string[] = [];
  let used = 0;
  for (const p of paras) {
    if (used + p.length <= max) {
      out.push(p);
      used += p.length;
      continue;
    }
    const room = max - used;
    const cut = p.slice(0, room).match(/^.*[.!?…](?=\s|$)/);
    if (cut !== null) out.push(cut[0]);
    else if (out.length === 0) out.push(`${p.slice(0, room).trimEnd()}…`);
    break;
  }
  return out;
}

/** The email for a newly hung painting: its photo, title, price and size,
 * her description, and a button to its page. The photo comes from
 * /api/painting-image, a fixed address that serves the painting's share
 * copy once the build that publishes it is live. */
export function paintingAlertEmail(
  site: string,
  p: PaintingAlert,
): BroadcastMail {
  const page = site + p.labelPath;
  const image = `${site}/api/painting-image?label=${encodeURIComponent(p.labelPath)}`;
  const facts = [
    p.sold ? "Sold" : formatPriceCAD(p.priceCents),
    p.medium,
    formatDimensions(p.widthIn, p.heightIn, p.depthIn),
  ].filter((s) => s !== "");
  const words = emailDescription(p.description);
  const subject = `New painting: ${p.title}`;
  const text = [
    `A new painting is hung in the gallery: ${p.title}`,
    facts.join(" · "),
    "",
    ...words.flatMap((w) => [w, ""]),
    `See it: ${page}`,
    "",
    "— Barbara",
    "",
    "Tired of these? Unsubscribe here:",
    "",
    "{{{RESEND_UNSUBSCRIBE_URL}}}",
  ].join("\n");
  const serif = "font-family:Georgia,'Times New Roman',serif;";
  const sans =
    "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;";
  const html = [
    '<!doctype html><html><body style="margin:0;padding:0;background-color:#f4eee1;">',
    `<div style="max-width:560px;margin:0 auto;padding:32px 20px;${sans}color:#2b2721;">`,
    `<p style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#a44a24;margin:0 0 12px;font-weight:bold;">New in the gallery</p>`,
    `<a href="${escapeHtml(page)}" style="display:block;text-decoration:none;">`,
    `<img src="${escapeHtml(image)}" width="520" alt="${escapeHtml(p.alt === "" ? p.title : p.alt)}" style="display:block;width:100%;max-width:520px;height:auto;border:0;background-color:#e9e0cf;" />`,
    "</a>",
    `<h1 style="${serif}font-size:28px;font-weight:normal;line-height:1.2;margin:20px 0 6px;">${escapeHtml(p.title)}</h1>`,
    `<p style="font-size:15px;margin:0 0 16px;color:#6b6257;"><strong style="color:#a44a24;">${escapeHtml(facts[0] ?? "")}</strong>${facts
      .slice(1)
      .map((f) => ` · ${escapeHtml(f)}`)
      .join("")}</p>`,
    ...words.map(
      (w) =>
        `<p style="font-size:16px;line-height:1.6;margin:0 0 16px;">${escapeHtml(w)}</p>`,
    ),
    `<p style="margin:24px 0;"><a href="${escapeHtml(page)}" style="display:inline-block;background-color:#a44a24;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:12px 22px;border-radius:6px;">See it on the site</a></p>`,
    '<p style="font-size:16px;margin:0 0 24px;">— Barbara</p>',
    '<hr style="border:none;border-top:1px solid #d8cdb8;margin:0 0 16px;" />',
    '<p style="font-size:13px;color:#6b6257;margin:0;">Tired of these? <a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#a44a24;">Unsubscribe here</a></p>',
    "</div></body></html>",
  ].join("");
  return { subject, text, html };
}

/** A painting email in place of the composed newsletter. */
export interface BroadcastOptions {
  mail?: BroadcastMail | undefined;
  confirmedCount?: number;
}

/** Broadcasts to the whole segment in one call. Returns false when
 * unconfigured or refused, and null if delivery is uncertain. */
export async function sendSegmentBroadcast(
  env: AppEnv,
  site: string,
  subject: unknown = "",
  body: unknown = "",
  opts: BroadcastOptions = {},
): Promise<boolean | null> {
  const seg = segmentId(env);
  if (env.RESEND_API_KEY === undefined || env.RESEND_API_KEY === "") {
    return false;
  }
  if (seg === "") return false;
  const inbox = artistInbox(env);
  if (inbox === "") return false;
  const {
    subject: cleanSubject,
    text,
    html,
  } = opts.mail ?? segmentBroadcastEmail(site, subject, body);
  try {
    const res = await fetchPaced("https://api.resend.com/broadcasts", {
      method: "POST",
      headers: resendHeaders(env),
      body: JSON.stringify({
        segment_id: seg,
        from: artistSender(env),
        reply_to: inbox,
        subject: cleanSubject,
        text,
        html,
        send: true,
      }),
    });
    if (!res.ok)
      await logEvent(env, {
        event: "broadcast.resend_refused",
        message: `Resend answered ${res.status} to a broadcast`,
        detail: {
          status: res.status,
          answer: (await res.text().catch(() => "")).slice(0, 500),
          subject: cleanSubject.slice(0, 120),
        },
      });
    // A gateway error can arrive after the provider accepted the send.
    return res.status >= 500 || res.status === 408 ? null : res.ok;
  } catch (err) {
    await logEvent(env, {
      event: "broadcast.threw",
      message: "Sending a broadcast threw",
      err,
    });
    return null;
  }
}

/** Adds the confirmed contact to the segment, or re-adds it. */
export async function syncContactSubscribed(
  env: AppEnv,
  email: string,
): Promise<boolean> {
  const seg = segmentId(env);
  if (env.RESEND_API_KEY === undefined || env.RESEND_API_KEY === "") {
    return false;
  }
  if (seg === "" || email === "") return false;
  try {
    const created = await fetch("https://api.resend.com/contacts", {
      method: "POST",
      headers: resendHeaders(env),
      body: JSON.stringify({
        email,
        unsubscribed: false,
        segments: [{ id: seg }],
      }),
    });
    if (created.ok) return true;
    // Already a contact (maybe one who unsubscribed in an email): switch
    // them back on and make sure they're in the segment.
    const contact = `https://api.resend.com/contacts/${encodeURIComponent(email)}`;
    const patched = await fetch(contact, {
      method: "PATCH",
      headers: resendHeaders(env),
      body: JSON.stringify({ unsubscribed: false }),
    });
    if (!patched.ok)
      await logEvent(env, {
        level: "warn",
        event: "list.contact_update_refused",
        message: `Resend answered ${patched.status} to a contact update`,
        detail: {
          answer: (await patched.text().catch(() => "")).slice(0, 500),
        },
      });
    const added = await fetch(
      `${contact}/segments/${encodeURIComponent(seg)}`,
      { method: "POST", headers: resendHeaders(env) },
    );
    if (!added.ok)
      await logEvent(env, {
        event: "list.contact_add_refused",
        message: `Resend answered ${added.status} to a contact add`,
        detail: { answer: (await added.text().catch(() => "")).slice(0, 500) },
      });
    return patched.ok && added.ok;
  } catch (err) {
    await logEvent(env, {
      event: "list.contact_sync_threw",
      message: "Adding a contact to the list threw",
      err,
    });
    return false;
  }
}

export async function syncContactRemoved(
  env: AppEnv,
  email: string,
): Promise<boolean> {
  const seg = segmentId(env);
  if (env.RESEND_API_KEY === undefined || env.RESEND_API_KEY === "") {
    return false;
  }
  if (seg === "" || email === "") return false;
  try {
    const res = await fetch(
      `https://api.resend.com/contacts/${encodeURIComponent(email)}`,
      { method: "DELETE", headers: resendHeaders(env) },
    );
    if (res.ok || res.status === 404) return true;
    await logEvent(env, {
      event: "list.contact_remove_refused",
      message: `Resend answered ${res.status} to a contact removal`,
      detail: { answer: (await res.text().catch(() => "")).slice(0, 500) },
    });
    return false;
  } catch (err) {
    await logEvent(env, {
      event: "list.contact_remove_threw",
      message: "Removing a contact from the list threw",
      err,
    });
    return false;
  }
}

// Only a list lookup failure is safe for an automatic workflow retry.
// An uncertain broadcast must keep its claim even if the provider was slow.
export type BroadcastResult = {
  kind: "lookupFailed" | "changed" | "refused" | "uncertain" | "empty" | "sent";
  total: number;
};

export async function sendCollectorBroadcast(
  env: AppEnv,
  site: string,
  subject: unknown = "",
  body: unknown = "",
  opts: BroadcastOptions = {},
): Promise<BroadcastResult> {
  if (!env.RESEND_API_KEY || !segmentId(env))
    return { kind: "refused", total: 0 };
  let total: number;
  try {
    total = await countSegmentContacts(env);
  } catch (err) {
    // Not "the list is empty": the list couldn't be read.
    await logEvent(env, {
      event: "broadcast.count_failed",
      message: "Couldn't read the email list before a broadcast",
      err,
    });
    return { kind: "lookupFailed", total: 0 };
  }
  if (opts.confirmedCount !== undefined && total !== opts.confirmedCount)
    return { kind: "changed", total };
  if (total === 0) return { kind: "empty", total: 0 };
  const inbox = artistInbox(env);
  if (inbox === "") {
    await logEvent(env, {
      event: "broadcast.missing_inbox",
      message: "Skipped collector broadcast because ARTIST_INBOX is not set",
      detail: { total },
    });
    return { kind: "refused", total };
  }
  const ok = await sendSegmentBroadcast(env, site, subject, body, opts).catch(
    () => null,
  );
  if (ok === null) return { kind: "uncertain", total };
  return { kind: ok ? "sent" : "refused", total };
}

/** Pushover's message limit, in characters. */
const PUSH_MESSAGE_MAX = 1024;

function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

async function sendPush(
  env: AppEnv,
  title: string,
  message: string,
): Promise<boolean> {
  const jobs: Promise<boolean>[] = [];
  if (
    env.PUSHOVER_APP_TOKEN !== undefined &&
    env.PUSHOVER_APP_TOKEN !== "" &&
    env.PUSHOVER_USER_KEY !== undefined &&
    env.PUSHOVER_USER_KEY !== ""
  ) {
    jobs.push(
      fetch("https://api.pushover.net/1/messages.json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: env.PUSHOVER_APP_TOKEN,
          user: env.PUSHOVER_USER_KEY,
          // Pushover refuses titles over 250 and messages over 1,024
          // characters: cut them, so a long note still reaches her phone.
          title: clip(title, 250),
          message: clip(message, PUSH_MESSAGE_MAX),
        }),
      }).then((res) => res.ok),
    );
  }
  if (jobs.length === 0) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}
