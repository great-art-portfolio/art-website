import type { AppEnv } from "../_lib/env";
import { paintingLabelPath } from "../../src/lib/painting-label";
import {
  commitFiles,
  gitConfig,
  headSha,
  isRefRace,
  readTextFile,
} from "../_lib/github";
import { PAINTING_FILE } from "../_lib/gallery-paths";
import { badRequest, json, notEnabled, serverError } from "../_lib/http";
import { artistInbox, sendSiteEmail } from "../_lib/notify";
import {
  expireOtherSessions,
  isPaidSale,
  saleEmail,
  type SaleStatus,
  verifyStripeSignature,
} from "../_lib/stripe";
import { parseStripeEvent } from "../_lib/validation";
import {
  markSold,
  parsePainting,
  soldSessionOf,
} from "../../src/lib/painting-edit";
import { logCapped, logEvent } from "../_lib/log";
import { forgetLivePainting } from "./checkout";

/** Reads of the painting a sale may take when commits keep landing. */
const MARK_TRIES = 3;

/**
 * Stripe webhook: a paid checkout marks the painting `sold: true` with a
 * commit, like a studio save, so it can't sell twice, then emails the
 * artist the buyer and shipping address. A failed commit answers 500 so
 * Stripe retries. Other events are acknowledged and ignored. The commit
 * records the session, so a repeat delivery of the same sale doesn't
 * commit again or warn her of a double sale; it just resends the sale
 * email in case it failed. A later studio relisting stays available.
 * A sale email that fails answers 500 too, so she always hears of it.
 * Every other open checkout for the painting is closed after the sold
 * commit (and when git fails, before answering 500, so an outage can't let
 * more buyers pay), then again once checkout's 15-second cache of the
 * painting has run out everywhere, catching any started meanwhile. The
 * commit builds on exactly the commit the painting was read at, so two
 * sales close together can't both pass as the first.
 */

/** Past checkout's 15 s cache of a painting, in every data centre. */
const RECLOSE_AFTER_MS = 20_000;
export const onRequestPost: PagesFunction<AppEnv> = async (context) => {
  const { env, request } = context;
  const payload = await request.text();
  const secret = env.STRIPE_WEBHOOK_SECRET ?? "";
  const signature = request.headers.get("stripe-signature");
  if (secret === "") {
    // Logged at most once per ten minutes: anyone can post here. A 501
    // (switched off) still makes Stripe retry, once the secret is set.
    await logCapped(env, {
      event: "sale.no_webhook_secret",
      message: "STRIPE_WEBHOOK_SECRET isn't set, so no sale can be recorded",
    });
    return notEnabled("The sale webhook", "Set STRIPE_WEBHOOK_SECRET.");
  }
  const valid = await verifyStripeSignature(
    payload,
    signature,
    secret,
    Math.floor(Date.now() / 1000),
  );
  if (!valid) {
    // A wrong secret shows up here on every real sale. Capped, since any
    // post with any stripe-signature header gets this far.
    if (signature !== null)
      await logCapped(env, {
        level: "warn",
        event: "sale.bad_signature",
        message:
          "A Stripe delivery failed its signature check: is STRIPE_WEBHOOK_SECRET the live endpoint's?",
      });
    return badRequest("Bad signature");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return badRequest("Invalid JSON");
  }
  const event = parseStripeEvent(raw);
  if (event === null) {
    // A checkout event we can't read may be a real sale: have Stripe
    // retry it (and log it) rather than drop it.
    const type =
      typeof raw === "object" && raw !== null && "type" in raw
        ? String((raw as { type: unknown }).type)
        : "";
    if (type.startsWith("checkout.session.")) {
      // Only the event's id: its body carries the buyer's details.
      await logEvent(env, {
        event: "sale.unreadable_event",
        message: "A checkout event couldn't be read; Stripe will retry",
        detail: {
          eventId:
            typeof raw === "object" && raw !== null && "id" in raw
              ? String((raw as { id: unknown }).id)
              : "",
          type,
        },
      });
      return serverError("Unreadable checkout event");
    }
    return json({ ignored: true });
  }
  if (!isPaidSale(event)) return json({ ignored: true });

  const file = event.data.object.metadata?.["painting_file"] ?? "";
  const title = event.data.object.metadata?.["painting_title"] ?? file;
  const session = event.data.object.id;
  const slug = event.data.object.metadata?.["painting_slug"] ?? "";
  const labelPath = event.data.object.metadata?.["painting_label"] ?? "";
  let status: SaleStatus = "unmarked";
  const config = gitConfig(env);
  // Close other checkouts now and again past the checkout cache.
  const closeOthers = () =>
    expireOtherSessions(env, { slug, file, labelPath }, session);
  const closeAgainLater = () => {
    const later = new Promise<void>((resolve) =>
      setTimeout(resolve, RECLOSE_AFTER_MS),
    ).then(closeOthers);
    if (typeof context.waitUntil === "function") context.waitUntil(later);
  };
  if (!PAINTING_FILE.test(file)) {
    await logEvent(env, {
      event: "sale.no_painting_file",
      message: "A sale carried no painting file",
      detail: { eventId: event.id, session },
    });
  } else if (config === null) {
    await logEvent(env, {
      event: "sale.github_unconfigured",
      message: "GitHub isn't configured, so a sold painting wasn't marked",
      detail: { file, session },
    });
  } else {
    try {
      for (let attempt = 1; ; attempt += 1) {
        const at = await headSha(config);
        const md = await readTextFile(config, file, at);
        const current = md === null ? null : parsePainting(md);
        if (md === null) {
          status = "replaced";
          await logEvent(env, {
            event: "sale.file_missing",
            message: "The sold painting's file is missing",
            detail: { file, session },
          });
        } else if (
          !current ||
          (labelPath
            ? labelPath !== (await paintingLabelPath(file, current.uploadId))
            : !!current.uploadId)
        ) {
          // A purged filename can belong to a new upload by the time
          // the payment or a delivery retry reaches us.
          status = "replaced";
          await logEvent(env, {
            event: "sale.painting_changed",
            message: "The checkout no longer matches the saved painting",
            detail: { file, session },
          });
        } else if (session && soldSessionOf(md) === session) {
          // Unticking Sold leaves the session on file. A delayed delivery
          // for it must respect that edit and leave new checkouts open.
          status = current.sold ? "duplicate" : "relisted";
        } else if (current.sold) {
          status = "alreadySold";
        } else {
          try {
            await commitFiles(
              config,
              `Sold online: ${title}`,
              [{ path: file, text: markSold(md, session) }],
              { parent: at },
            );
          } catch (err) {
            // Something landed after the read: read again, since it may
            // be another sale of this painting.
            if (isRefRace(err) && attempt < MARK_TRIES) continue;
            throw err;
          }
          status = "marked";
          await forgetLivePainting(file);
        }
        break;
      }
    } catch (err) {
      await logEvent(env, {
        event: "sale.mark_failed",
        message: "Couldn't mark a sold painting; Stripe will retry",
        err,
        detail: { file, session },
      });
      // Git is down: close the others anyway, so nobody else can pay.
      await closeOthers();
      closeAgainLater();
      return serverError("Could not mark the painting sold");
    }
  }

  const mail = saleEmail(event, status);
  const delivery = sendSiteEmail(env, {
    to: [artistInbox(env)],
    ...(event.data.object.customer_details?.email
      ? { replyTo: event.data.object.customer_details.email }
      : {}),
    ...mail,
  }).catch(async (err: unknown) => {
    await logEvent(env, {
      event: "sale.email_threw",
      message: "The sale email threw",
      err,
      detail: { session },
    });
    return false;
  });
  // A slow or failed email must not leave the other buyers able to pay.
  if (status !== "relisted") {
    await closeOthers();
    closeAgainLater();
  }
  if (!(await delivery)) {
    // Stripe retries; the painting is already marked, so the retry only
    // sends this email.
    await logEvent(env, {
      event: "sale.email_not_sent",
      message: "The sale email didn't go out; Stripe will retry",
      detail: { session, subject: mail.subject },
    });
    return serverError("Sale email not sent");
  }
  return json(
    status === "duplicate" || status === "relisted"
      ? { ok: true, duplicate: true }
      : { ok: true, alreadySold: status === "alreadySold" },
  );
};
