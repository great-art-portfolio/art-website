import type { AppEnv } from "../_lib/env";
import { PAINTING_FILE } from "../_lib/gallery-paths";
import { gitConfig, readTextFile } from "../_lib/github";
import {
  isLocalRequest,
  json,
  requireAdmin,
  sameSecret,
  serverError,
} from "../_lib/http";
import { logEvent } from "../_lib/log";
import {
  cleanBroadcastBody,
  cleanBroadcastSubject,
  paintingAlertEmail,
  segmentBroadcastEmail,
  sendCollectorBroadcast,
  type BroadcastOptions,
  type BroadcastResult,
  type PaintingAlert,
} from "../_lib/notify";
import { LABEL_PATH, parseCatalog } from "../_lib/validation";
import { parsePainting } from "../../src/lib/painting-edit";
import { slugifyTitle } from "../../src/lib/site";

// A new delivery outcome must explicitly choose what happens to the
// reservation. Only a failure before contacting the sender can auto-retry.
const deliveryPolicy = {
  lookupFailed: "retry",
  changed: "release",
  refused: "release",
  uncertain: "hold",
  empty: "empty",
  sent: "sent",
} as const satisfies Record<
  BroadcastResult["kind"],
  "retry" | "release" | "hold" | "empty" | "sent"
>;

const uncertainMailing = () =>
  json(
    {
      error:
        "This email may already be on its way. Check delivery before sending again.",
    },
    { status: 409 },
  );

/** Match a release against the deployed catalog and the current file.
 * A previous release of the same URL is not evidence this one is live. */
async function paintingFor(
  env: AppEnv,
  origin: string,
  id: string,
): Promise<PaintingAlert | Response> {
  const waiting = () =>
    json({ error: "The painting isn’t live yet." }, { status: 404 });
  if (!id) return waiting();
  const config = gitConfig(env);
  if (!config) throw new Error("Painting lookup is not configured.");
  const res = await env.ASSETS.fetch(new Request(origin + "/catalog.json"));
  if (!res.ok) return waiting();
  const entry = parseCatalog(await res.json()).find(
    (p) => p.announcementId === id,
  );
  if (
    !entry?.labelPath ||
    !LABEL_PATH.test(entry.labelPath) ||
    !entry.image ||
    !PAINTING_FILE.test(entry.file)
  )
    return waiting();
  const page = await env.ASSETS.fetch(
    new Request(origin + "/paintings/" + entry.slug),
  );
  if (page.status !== 200) return waiting();
  const md = await readTextFile(config, entry.file);
  const parsed = md === null ? null : parsePainting(md);
  if (!parsed || parsed.draft || parsed.trash || parsed.announcementId !== id)
    return json(
      { error: "This release is no longer published." },
      { status: 409 },
    );
  if (
    !parsed.title ||
    parsed.title !== entry.title ||
    slugifyTitle(parsed.title) !== entry.slug ||
    parsed.sold !== entry.sold ||
    Math.round(Number(parsed.price) * 100) !== entry.priceCents ||
    parsed.description.trim() !== entry.description.trim()
  )
    return waiting();
  const num = (v: string): number | null => {
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    slug: entry.slug,
    labelPath: entry.labelPath,
    title: parsed.title,
    priceCents: Math.round((num(parsed.price) ?? 0) * 100),
    sold: parsed.sold,
    medium: parsed.medium,
    widthIn: num(parsed.widthIn),
    heightIn: num(parsed.heightIn),
    depthIn: num(parsed.depthIn),
    description: parsed.description,
    alt: parsed.alt,
  };
}

/** Only an explicit newsletter composition can send generic copy. Painting
 * releases are announced by the workflow after deployment. */
export const onRequestPost: PagesFunction<AppEnv> = async (context) => {
  // The publishing workflows can send a painting alert only, never custom text.
  const alertsKey = context.env.ALERTS_TOKEN ?? "";
  const viaAlertsKey =
    alertsKey !== "" &&
    sameSecret(
      context.request.headers.get("authorization") ?? "",
      `Bearer ${alertsKey}`,
    );
  const denied = viaAlertsKey
    ? null
    : await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  let body: Record<string, unknown>;
  try {
    const raw: unknown = await context.request.json();
    body =
      typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
  } catch {
    body = {};
  }
  const emailOpt = body["email"];
  const emailCopy =
    typeof emailOpt === "object" && emailOpt !== null
      ? (emailOpt as Record<string, unknown>)
      : null;
  if (viaAlertsKey && emailCopy !== null)
    return json(
      { error: "This key only sends the standard publish alert." },
      { status: 403 },
    );
  if (emailOpt === false) return json({ emailed: false, emailTotal: 0 });
  // Local list counts can come from mock contacts. The provider's
  // broadcast endpoint always targets the real segment, even in dev.
  if (isLocalRequest(context.request))
    return json(
      { error: "This is a local preview. No email was sent." },
      { status: 501 },
    );
  if (
    emailOpt !== true &&
    (!emailCopy ||
      typeof emailCopy["subject"] !== "string" ||
      typeof emailCopy["body"] !== "string")
  )
    return json(
      { error: "Choose a painting or write an email." },
      { status: 400 },
    );
  try {
    const site = context.env.SITE_URL ?? "https://barbart.ca";
    const opts: BroadcastOptions = {};
    const rawId = emailCopy === null ? body["announcementId"] : body["sendId"];
    const id = typeof rawId === "string" ? rawId : "";
    if (emailCopy === null) {
      const painting = await paintingFor(
        context.env,
        new URL(context.request.url).origin,
        id,
      );
      if (painting instanceof Response) return painting;
      opts.mail = paintingAlertEmail(site, painting);
      // Claim before contacting the provider. Never retry an ambiguous send.
      const claimed = await context.env.DB.prepare(
        "INSERT INTO painting_announcements (id,slug) VALUES (?,?) ON CONFLICT(id) DO NOTHING RETURNING id",
      )
        .bind(id, painting.slug)
        .first();
      if (!claimed) {
        const prior = await context.env.DB.prepare(
          "SELECT status FROM painting_announcements WHERE id = ?",
        )
          .bind(id)
          .first<{ status: string }>();
        if (prior?.status === "sent" || prior?.status === "empty")
          return json({
            emailed: false,
            emailTotal: 0,
            repeat: true,
            failed: false,
          });
        return json(
          {
            error:
              "This mailing has already started. Check its delivery before retrying.",
          },
          { status: 409 },
        );
      }
    } else {
      // Only the current studio supplies a fresh id and the list size she
      // confirmed. A null count is the explicit "send anyway" prompt.
      const count = body["confirmedCount"];
      if (
        !/^[0-9a-f-]{36}$/i.test(id) ||
        (count !== null &&
          (typeof count !== "number" ||
            !Number.isSafeInteger(count) ||
            count <= 0))
      )
        return json(
          {
            error: "Reload the email page and confirm the list before sending.",
          },
          { status: 400 },
        );
      if (count !== null) opts.confirmedCount = count;
      if (!context.env.RESEND_API_KEY || !context.env.RESEND_SEGMENT_ID)
        return json(
          { error: "The email list isn't set up yet." },
          { status: 503 },
        );
      const claimed = await context.env.DB.prepare(
        "INSERT INTO newsletter_sends (id) VALUES (?) ON CONFLICT(id) DO NOTHING RETURNING id",
      )
        .bind(id)
        .first();
      if (!claimed) {
        const prior = await context.env.DB.prepare(
          "SELECT total FROM newsletter_sends WHERE id = ?",
        )
          .bind(id)
          .first<{ total: number | null }>();
        if (prior?.total == null) return uncertainMailing();
        return json({
          emailed: true,
          emailTotal: prior.total,
          repeat: true,
          failed: false,
        });
      }
    }
    const result = await sendCollectorBroadcast(
      context.env,
      site,
      emailCopy === null ? "" : cleanBroadcastSubject(emailCopy["subject"]),
      emailCopy === null ? "" : cleanBroadcastBody(emailCopy["body"]),
      opts,
    ).catch(async (err: unknown) => {
      await logEvent(context.env, {
        event: "broadcast.threw",
        message: "The broadcast threw",
        err,
        request: context.request,
      });
      return { kind: "uncertain" as const, total: 0 };
    });
    const policy = deliveryPolicy[result.kind];
    if (emailCopy === null) {
      if (policy === "retry" || policy === "release") {
        // No delivery took place. Release only this attempt's reservation.
        await context.env.DB.prepare(
          "DELETE FROM painting_announcements WHERE id = ? AND status = 'sending'",
        )
          .bind(id)
          .run();
      } else {
        const state = policy === "hold" ? "failed" : policy;
        await context.env.DB.prepare(
          "UPDATE painting_announcements SET status = ? WHERE id = ?",
        )
          .bind(state, id)
          .run();
      }
    } else if (policy === "hold") {
      // Keep the reservation if the provider may have accepted the send.
      return uncertainMailing();
    } else if (policy === "sent") {
      await context.env.DB.prepare(
        "UPDATE newsletter_sends SET total = ? WHERE id = ?",
      )
        .bind(result.total, id)
        .run();
    } else {
      // A count failure, changed audience or explicit refusal is safe to retry.
      await context.env.DB.prepare("DELETE FROM newsletter_sends WHERE id = ?")
        .bind(id)
        .run();
      if (result.kind === "changed")
        return json(
          {
            error:
              "The subscriber count changed. Nothing was sent. Confirm the new count and try again.",
          },
          { status: 409 },
        );
    }
    return json({
      emailed: policy === "sent",
      emailTotal: result.total,
      failed: policy !== "sent" && policy !== "empty",
      ...(policy === "retry" ? { retryable: true } : {}),
    });
  } catch (err) {
    await logEvent(context.env, {
      event: "notify.threw",
      message: "The notify endpoint threw",
      err,
      request: context.request,
    });
    return serverError();
  }
};

/** Admin: the email a send would deliver, for the Email page preview. */
export const onRequestGet: PagesFunction<AppEnv> = async (context) => {
  const denied = await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  try {
    const site = context.env.SITE_URL ?? "https://barbart.ca";
    // The preview request includes the draft subject and body.
    const params = new URL(context.request.url).searchParams;
    const { subject, text, html } = segmentBroadcastEmail(
      site,
      cleanBroadcastSubject(params.get("subject")),
      cleanBroadcastBody(params.get("body")),
    );
    return json({ emailSubject: subject, emailText: text, emailHtml: html });
  } catch (err) {
    await logEvent(context.env, {
      event: "notify.preview_threw",
      message: "The email preview threw",
      err,
      request: context.request,
    });
    return serverError();
  }
};
