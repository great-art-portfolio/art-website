import type { AppEnv } from "../_lib/env";
import { PAINTING_FILE } from "../_lib/gallery-paths";
import { gitConfig, readTextFile } from "../_lib/github";
import { json, requireAdmin, sameSecret, serverError } from "../_lib/http";
import { logEvent } from "../_lib/log";
import {
  cleanBroadcastBody,
  cleanBroadcastSubject,
  paintingAlertEmail,
  segmentBroadcastEmail,
  sendCollectorBroadcast,
  type BroadcastOptions,
  type PaintingAlert,
} from "../_lib/notify";
import { parseCatalog } from "../_lib/validation";
import { parsePainting } from "../../src/lib/painting-edit";
import { slugifyTitle } from "../../src/lib/site";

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
  if (!entry || !entry.image || !PAINTING_FILE.test(entry.file))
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
    const id =
      typeof body["announcementId"] === "string" ? body["announcementId"] : "";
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
      return { sent: 0, total: 0, failed: true };
    });
    if (emailCopy === null) {
      const state =
        result.sent > 0
          ? "sent"
          : result.failed ||
              !context.env.RESEND_API_KEY ||
              !context.env.RESEND_SEGMENT_ID
            ? "failed"
            : "empty";
      await context.env.DB.prepare(
        "UPDATE painting_announcements SET status = ? WHERE id = ?",
      )
        .bind(state, id)
        .run();
      if (state === "failed") result.failed = true;
    }
    return json({
      emailed: result.sent > 0,
      emailTotal: result.total,
      // The send was tried and didn't go out (logged as broadcast.*).
      failed: result.failed,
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
