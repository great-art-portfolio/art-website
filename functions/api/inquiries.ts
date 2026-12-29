import { MESSAGE_LIMIT, messageLength } from "../../src/lib/inquiry";
import { paintingLabelPath } from "../../src/lib/painting-label";
import { isLocale } from "../../src/i18n/locales";
import type { AppEnv } from "../_lib/env";
import { PAINTING_FILE } from "../_lib/gallery-paths";
import { badRequest, json, serverError, spamCheckFailed } from "../_lib/http";
import { logEvent } from "../_lib/log";
import { sendInquiryNotifications } from "../_lib/notify";
import { turnstileOk } from "../_lib/turnstile";
import {
  LABEL_PATH,
  parseCompleteCatalog,
  type CatalogItem,
} from "../_lib/validation";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Attempt = { id: number; at: string; receipts: string[] };

// The random submission ID alone mustn't confirm delivery of a different
// work, buyer or message. Never keep their details in the receipt table.
async function receiptFor(match: (string | null)[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(match));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

const DELIVERED = `SELECT 1 FROM inquiry_receipts WHERE fingerprint = ?
  AND at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')`;

async function saveReceipt(env: AppEnv, fingerprint: string) {
  await env.DB?.prepare(
    "INSERT OR IGNORE INTO inquiry_receipts (fingerprint) VALUES (?)",
  )
    .bind(fingerprint)
    .run();
}

// A retry may arrive long after the ordinary double-submit window. Match
// its queue id only within the same buyer, work and message. Older clients
// can still retry by content for 15 minutes.
const MATCH_INQUIRY = `work_key = ? AND buyer_email = ? AND message = ?
  AND (submission_id = ? OR at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-15 minutes'))`;

/** Saves the inquiry before anything is sent, so a failed email never
 * loses it. "repeat" when the same note from the same buyer about the same
 * painting was sent in the last 15 minutes. "pending" means another copy
 * may still be sending. The check and the save are one statement, so
 * two copies arriving at once can't both pass. A row stuck "received" for
 * over a minute (its attempt died) doesn't count, so its retry goes
 * through. Null when the save itself failed (logged; sending goes on). */
async function recordInquiry(
  env: AppEnv,
  request: Request,
  row: {
    slug: string;
    workKey: string;
    submissionId: string | null;
    paintingTitle: string;
    buyerName: string;
    buyerEmail: string;
    message: string;
    locale: string;
  },
): Promise<Attempt | "repeat" | "pending" | null> {
  if (env.DB?.prepare === undefined) return null;
  let duplicate = false;
  try {
    const match = [row.workKey, row.buyerEmail, row.message, row.submissionId];
    const receipt = row.submissionId ? await receiptFor(match) : null;
    // Select and reclaim the same backup atomically. A NULL id allocates a
    // new row. A delivered or in-flight row cannot be reclaimed.
    const attempt = await env.DB.prepare(
      `INSERT INTO inquiries (slug, painting_title, buyer_name, buyer_email, message, locale, work_key, submission_id, id)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, (
         SELECT id FROM inquiries WHERE ${MATCH_INQUIRY} ORDER BY at DESC, id DESC LIMIT 1
       ) WHERE NOT EXISTS (${DELIVERED})
       ON CONFLICT(id) DO UPDATE SET
         status = 'received', error = '', at = excluded.at,
         slug = excluded.slug, painting_title = excluded.painting_title,
         buyer_name = excluded.buyer_name, locale = excluded.locale,
         submission_id = COALESCE(inquiries.submission_id, excluded.submission_id)
       WHERE status = 'failed' OR
         (status = 'received' AND at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 minute'))
       RETURNING id, at, submission_id`,
    )
      .bind(
        row.slug,
        row.paintingTitle,
        row.buyerName,
        row.buyerEmail,
        row.message,
        row.locale,
        row.workKey,
        row.submissionId,
        ...match,
        receipt,
      )
      .first<{ id: number; at: string; submission_id: string | null }>();
    if (attempt != null) {
      // A manual retry on another page can have a new ID while the first
      // attempt still lives in the browser queue. Acknowledge both on success.
      const receipts = receipt ? [receipt] : [];
      if (attempt.submission_id && attempt.submission_id !== row.submissionId) {
        receipts.push(
          await receiptFor([
            row.workKey,
            row.buyerEmail,
            row.message,
            attempt.submission_id,
          ]),
        );
      }
      return { id: attempt.id, at: attempt.at, receipts };
    }
    // Only a recorded delivery lets the outbox discard its copy.
    duplicate = true;
    const sent = await env.DB.prepare(
      `SELECT submission_id FROM inquiries WHERE ${MATCH_INQUIRY} AND status = 'sent'
       UNION ALL SELECT ? WHERE EXISTS (${DELIVERED}) LIMIT 1`,
    )
      .bind(...match, row.submissionId, receipt)
      .first<{ submission_id: string | null }>();
    if (sent == null) return "pending";
    // Only a new ID needs a receipt. Replays do not extend retention.
    if (receipt && sent.submission_id !== row.submissionId)
      await saveReceipt(env, receipt);
    return "repeat";
  } catch (err) {
    await logEvent(env, {
      event: duplicate
        ? "inquiry.delivery_check_failed"
        : "inquiry.record_failed",
      message: duplicate
        ? "Couldn't check the earlier delivery"
        : "Couldn't save an inquiry before sending it",
      err,
      detail: { slug: row.slug },
      request,
    });
    return duplicate ? "pending" : null;
  }
}

async function markInquiry(
  env: AppEnv,
  attempt: Attempt | null,
  status: "sent" | "failed",
  error = "",
): Promise<void> {
  if (attempt === null || env.DB?.prepare === undefined) return;
  // A late failure from an expired attempt must never undo a newer send.
  try {
    await env.DB.prepare(
      "UPDATE inquiries SET status = ?, error = ? WHERE id = ? AND status != 'sent' AND (at = ? OR ? = 'sent')",
    )
      .bind(status, error.slice(0, 500), attempt.id, attempt.at, status)
      .run();
    if (status === "sent")
      for (const receipt of attempt.receipts) await saveReceipt(env, receipt);
  } catch (err) {
    await logEvent(env, {
      event: "inquiry.status_failed",
      message: "Couldn't record the inquiry outcome",
      err,
      detail: { inquiryId: attempt.id, status },
    });
  }
}

/** Drops sent delivery backups after 24 hours and failed ones after 30 days.
 * Runs best-effort via waitUntil so it never delays the buyer's response. */
async function pruneInquiries(env: AppEnv): Promise<void> {
  if (env.DB?.prepare === undefined) return;
  await env.DB.prepare(
    "DELETE FROM inquiry_receipts WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')",
  )
    .run()
    .catch(() => undefined);
  await env.DB.prepare(
    "DELETE FROM inquiries WHERE " +
      "(status = 'sent' AND at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')) OR " +
      "(status != 'sent' AND at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days'))",
  )
    .run()
    .catch(() => undefined);
}

/**
 * Public: a visitor asks about a painting or privacy. The note is saved in
 * the D1 `inquiries` delivery backup (pruned after 24 hours once sent, or 30
 * days if delivery fails), then emailed to the artist through Resend with the
 * buyer as reply-to, plus an optional Pushover alert. A row left at "failed"
 * never reached her.
 */
export const onRequestPost: PagesFunction<AppEnv> = async (context) => {
  let body: Record<string, unknown>;
  try {
    const raw: unknown = await context.request.json();
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return badRequest("Invalid JSON");
    }
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("Invalid JSON");
  }
  if (typeof context.waitUntil === "function") {
    context.waitUntil(pruneInquiries(context.env));
  } else {
    void pruneInquiries(context.env);
  }
  // Honeypot field. It's hidden from people, so only bots fill it.
  if (typeof body["website"] === "string" && body["website"] !== "") {
    return json({ ok: true });
  }
  if (
    !(await turnstileOk(
      context.env,
      body["turnstileToken"],
      context.request.headers.get("cf-connecting-ip"),
      context.request,
    ))
  ) {
    return spamCheckFailed();
  }
  const buyerName =
    typeof body["name"] === "string" ? body["name"].trim().slice(0, 120) : "";
  const buyerEmail =
    typeof body["email"] === "string" ? body["email"].trim().slice(0, 160) : "";
  const rawMessage = typeof body["message"] === "string" ? body["message"] : "";
  if (messageLength(rawMessage) > MESSAGE_LIMIT)
    return badRequest(
      `Please shorten the message to ${MESSAGE_LIMIT} characters or fewer.`,
    );
  const message = rawMessage.trim();
  if (buyerName === "" || !EMAIL_RE.test(buyerEmail)) {
    return badRequest("Name and a valid email are required");
  }

  // Privacy questions remain deliverable even if the featured painting
  // changes before an offline retry. They never take a title or price.
  const painting =
    body["topic"] === "privacy"
      ? null
      : await inquiryPainting(context.env, context.request, body);
  const submissionId =
    typeof body["submissionId"] === "string" &&
    /^[a-f0-9-]{36}$/i.test(body["submissionId"])
      ? body["submissionId"]
      : null;
  if (painting instanceof Response) {
    // A successful send can outlive the listing. A receipt may confirm the
    // exact old note but must never authorize sending to a retired listing.
    const file = body["paintingFile"];
    const label = body["labelPath"];
    if (
      painting.status === 400 &&
      submissionId &&
      typeof file === "string" &&
      PAINTING_FILE.test(file) &&
      (label === undefined ||
        (typeof label === "string" && LABEL_PATH.test(label))) &&
      context.env.DB
    ) {
      const workKey =
        typeof label === "string" && label !== (await paintingLabelPath(file))
          ? label
          : file;
      const receipt = await receiptFor([
        workKey,
        buyerEmail,
        message,
        submissionId,
      ]);
      try {
        const delivered = await context.env.DB.prepare(DELIVERED)
          .bind(receipt)
          .first();
        if (delivered) return json({ ok: true, repeat: true }, { status: 201 });
      } catch (err) {
        await logEvent(context.env, {
          event: "inquiry.delivery_check_failed",
          message: "Couldn't verify a retired painting's delivery",
          err,
          request: context.request,
        });
        return serverError("Couldn't check delivery just now.");
      }
    }
    return painting;
  }
  // A slash keeps privacy retries distinct from a painting named Privacy.
  const slug = painting?.slug ?? "/privacy";
  const note = {
    buyerName,
    buyerEmail,
    message,
    locale: isLocale(body["locale"]) ? body["locale"] : "en",
  } as const;
  const recorded = await recordInquiry(context.env, context.request, {
    ...note,
    slug,
    workKey: painting?.workKey ?? "/privacy",
    submissionId,
    paintingTitle: painting?.title ?? "Privacy",
  });
  if (recorded === "repeat")
    return json({ ok: true, repeat: true }, { status: 201 });
  // Even older pages and service workers keep 5xx responses queued.
  // A 202 would look like delivery and a 4xx would discard the note.
  if (recorded === "pending")
    return json(
      { pending: true },
      { status: 503, headers: { "Retry-After": "60" } },
    );
  const id = recorded?.id ?? null;
  try {
    // Awaited rather than waitUntil, so the buyer only sees "thanks" once a
    // channel delivered. A 5xx makes the offline outbox keep it for retry.
    const result = await sendInquiryNotifications(
      context.env,
      painting === null
        ? { ...note, topic: "privacy" }
        : {
            ...note,
            topic: "painting",
            paintingTitle: painting.title,
            priceCents: painting.priceCents,
          },
    );
    if (!result.emailed && !result.pushed) {
      await markInquiry(
        context.env,
        recorded,
        "failed",
        "no channel delivered",
      );
      await logEvent(context.env, {
        event: "inquiry.not_delivered",
        message:
          "An inquiry reached no channel (email and push both failed or are off)",
        detail: { inquiryId: id, slug },
        request: context.request,
      });
      return serverError("Notifications are not configured — try again later.");
    }
    await markInquiry(context.env, recorded, "sent");
    return json({ ok: true }, { status: 201 });
  } catch (err) {
    await markInquiry(context.env, recorded, "failed", String(err));
    await logEvent(context.env, {
      event: "inquiry.send_threw",
      message: "Sending an inquiry threw",
      err,
      detail: { inquiryId: id, slug },
      request: context.request,
    });
    return serverError();
  }
};

/** Only the catalog can supply the title and price sent to the artist. */
async function inquiryPainting(
  env: AppEnv,
  request: Request,
  body: Record<string, unknown>,
): Promise<
  | (Pick<CatalogItem, "slug" | "title" | "priceCents"> & { workKey: string })
  | Response
> {
  let catalog: CatalogItem[] | null = null;
  try {
    const res = await env.ASSETS.fetch(
      new Request(new URL("/catalog.json", request.url)),
    );
    if (res.ok) catalog = parseCompleteCatalog(await res.json());
  } catch {
    catalog = null;
  }
  // A 5xx keeps the note in the outbox for another try.
  if (catalog === null)
    return serverError("Couldn't send just now — it will try again.");
  const matches = inquiryMatches(catalog, body);
  const painting = matches[0];
  if (!painting) return badRequest("That painting isn't on the site any more.");
  if (matches.length > 1) {
    // Don't lose a genuine older message or guess which work it concerns.
    // A separate key keeps it from suppressing an unambiguous inquiry.
    return {
      workKey:
        "/uncertain/" +
        JSON.stringify(matches.map((p) => p.file || p.slug).sort()),
      slug:
        "/uncertain/" +
        matches
          .map((p) => p.slug)
          .sort()
          .join("/"),
      title: matches.map((p) => p.title).join(" or "),
      priceCents: 0,
    };
  }
  return {
    workKey:
      painting.uploaded && painting.labelPath
        ? painting.labelPath
        : painting.file || "/slug/" + painting.slug,
    slug: painting.slug,
    title: painting.title,
    priceCents: painting.sold ? 0 : painting.priceCents,
  };
}

function inquiryMatches(catalog: CatalogItem[], body: Record<string, unknown>) {
  // A printed label survives a rename, but changes when a purged file is
  // reused. Never fall back to a title or filename after a label mismatch.
  if ("labelPath" in body)
    return catalog.filter(
      (p) =>
        !!p.labelPath &&
        p.labelPath === body["labelPath"] &&
        p.file === body["paintingFile"],
    );

  // Old outbox entries predate upload IDs. Only a legacy work can safely
  // inherit a message that identified its painting by filename alone.
  catalog = catalog.filter(
    (p) => p.uploaded === false || (!p.labelPath && p.uploaded === undefined),
  );
  if ("paintingFile" in body)
    return catalog.filter(
      (p) => p.file !== "" && p.file === body["paintingFile"],
    );

  // Older pages sent a slug or just an English title. A print and its
  // original can have occupied the same URL at different times.
  const title =
    typeof body["paintingTitle"] === "string"
      ? body["paintingTitle"].trim()
      : "";
  const slug = body["slug"];
  const bySlug = (name: unknown) =>
    catalog.filter(
      (p) =>
        typeof name === "string" &&
        name !== "" &&
        (p.slug === name ||
          p.aliases.includes(name) ||
          p.reusedSlugs.includes(name)),
    );
  let matches = bySlug(slug);
  if (!matches.length && title)
    matches = bySlug(catalog.find((p) => p.title === title)?.slug);
  if (matches.length < 2) return matches;
  // The old price is only a tie-breaker among documented owners of this
  // URL. Never quote a browser-supplied amount in the notification.
  const priced = matches.filter((p) => p.priceCents === body["priceCents"]);
  return priced.length === 1 ? priced : matches;
}
