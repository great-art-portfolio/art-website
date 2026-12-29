import { isLocale, localePath, type Locale } from "../../src/i18n/locales";
import { t } from "../../src/i18n/strings";
import { formatPriceCAD } from "../../src/lib/money";
import { flag, type AppEnv } from "./env";
import { logEvent } from "./log";
import type {
  CatalogItem,
  CheckoutBody,
  StripeAddress,
  StripeEvent,
} from "./validation";

/**
 * Stripe Checkout, off until ENABLE_STRIPE="true" and STRIPE_SECRET_KEY are
 * set. Buyers pay on Stripe's hosted page (cards, Apple Pay, Google Pay), so
 * no card data touches this site. The webhook (STRIPE_WEBHOOK_SECRET) marks
 * the painting sold. STRIPE_TAX="true" adds Stripe Tax, which needs the
 * head office address and tax registrations set in the Stripe dashboard.
 */

/** Checkout links expire after Stripe's 30-minute minimum, so a stale
 * page can't pay for long after the painting sold elsewhere. */
const SESSION_MINUTES = 30;

/** Countries the buyer can ship to. She ships from Calgary. */
const SHIP_TO = ["CA", "US"];

const set = (v: string | undefined): boolean => (v ?? "") !== "";

/** On only when a sale can be recorded and told: the webhook secret (or no
 * sale is ever marked sold) and the sale email (or she never hears of it,
 * and Stripe retries forever). */
export function stripeEnabled(env: AppEnv): boolean {
  return (
    flag(env.ENABLE_STRIPE) &&
    set(env.STRIPE_SECRET_KEY) &&
    set(env.STRIPE_WEBHOOK_SECRET) &&
    set(env.RESEND_API_KEY) &&
    set(env.ARTIST_INBOX)
  );
}

/** What switching card checkout on needs, for the 501 answer. */
export const STRIPE_SETUP =
  'Set ENABLE_STRIPE="true", STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (plus RESEND_API_KEY and ARTIST_INBOX for the sale email) in Cloudflare, then redeploy.';

export type Sellable =
  | { ok: true; item: CatalogItem }
  | { ok: false; status: number; error: string };

/** The painting as git has it now, which can be newer than the build:
 * "missing" when its file is gone, null when git couldn't be read. */
export type LivePainting =
  | {
      labelPath: string;
      title: string;
      sold: boolean;
      draft: boolean;
      trash: boolean;
      priceCents: number;
    }
  | "missing"
  | null;

const refusals = {
  missing: "That painting isn't for sale.",
  sold: "Sorry, this painting has just sold.",
  stale: "This page is out of date. Reload it and try again.",
};

// The buyer sees these 4xx replies directly on the painting page.
function refused(reason: keyof typeof refusals, locale?: string): Sellable {
  const words = isLocale(locale) && locale !== "en" ? t(locale) : null;
  return {
    ok: false,
    status: reason === "missing" ? 404 : 409,
    error: !words
      ? refusals[reason]
      : reason === "sold"
        ? words.painting.soldNote
        : words.paintingClient.checkoutUnavailable,
  };
}

/** Matches the page's request against the built catalog, then against
 * git when it's known (a sale, an edit or a deletion since the build). The
 * price and title must agree, so a stale or edited page can't set its own
 * price. */
export function findSellable(
  catalog: CatalogItem[],
  body: CheckoutBody,
  live: LivePainting = null,
): Sellable {
  const item = catalog.find((p) => p.slug === body.slug);
  if (item === undefined || live === "missing")
    return refused("missing", body.locale);
  // Two different works can share the same title and price over time.
  if (
    item.labelPath !== body.labelPath ||
    (live && item.labelPath && item.labelPath !== live.labelPath)
  )
    return refused("stale", body.locale);
  if (item.sold || live?.sold === true) return refused("sold", body.locale);
  if (live !== null && (live.draft || live.trash))
    return refused("missing", body.locale);
  if (item.title !== body.title || item.priceCents !== body.priceCents)
    return refused("stale", body.locale);
  // Repriced in the studio since the build.
  if (
    live !== null &&
    (live.priceCents !== item.priceCents || live.title !== item.title)
  )
    return refused("stale", body.locale);
  return { ok: true, item };
}

/** Form fields for POST /v1/checkout/sessions. Cards only, which include
 * Apple Pay and Google Pay (see below). */
export function checkoutParams(
  item: CatalogItem,
  origin: string,
  opts: { tax: boolean; nowSec: number; locale?: Locale },
): URLSearchParams {
  const loc: Locale = opts.locale ?? "en";
  const words = t(loc).painting;
  const p = new URLSearchParams();
  p.set("mode", "payment");
  p.set("line_items[0][quantity]", "1");
  p.set("line_items[0][price_data][currency]", "cad");
  p.set("line_items[0][price_data][unit_amount]", String(item.priceCents));
  p.set("line_items[0][price_data][product_data][name]", item.title);
  p.set(
    "line_items[0][price_data][product_data][description]",
    item.print ? words.print : words.eyebrow,
  );
  p.set("metadata[painting_slug]", item.slug);
  p.set("metadata[painting_title]", item.title);
  p.set("metadata[painting_file]", item.file);
  if (item.labelPath) p.set("metadata[painting_label]", item.labelPath);
  p.set(
    "payment_intent_data[description]",
    `${item.print ? "Print" : "Painting"}: ${item.title}`,
  );
  SHIP_TO.forEach((c, i) => {
    p.set(`shipping_address_collection[allowed_countries][${i}]`, c);
  });
  p.set("phone_number_collection[enabled]", "true");
  // Cards only (Apple Pay and Google Pay ride on cards). Delayed methods
  // like bank debits or pay-later would leave the painting buyable for
  // days before the money cleared.
  p.set("payment_method_types[0]", "card");
  if (opts.tax) {
    // Tax is added on top of the listed price. An original painting is
    // plain tangible goods in Stripe's codes (there is no artwork code).
    p.set("automatic_tax[enabled]", "true");
    p.set("line_items[0][price_data][tax_behavior]", "exclusive");
    p.set("line_items[0][price_data][product_data][tax_code]", "txcd_99999999");
  }
  // A minute over the minimum: the Worker's clock is read before the call
  // reaches Stripe, and exactly 30 minutes would arrive as just under it.
  p.set("expires_at", String(opts.nowSec + SESSION_MINUTES * 60 + 60));
  p.set(
    "success_url",
    `${origin}${localePath(loc, "/thanks")}?painting=${encodeURIComponent(item.slug)}`,
  );
  p.set(
    "cancel_url",
    `${origin}${localePath(loc, item.labelPath ?? `/paintings/${encodeURIComponent(item.slug)}`)}`,
  );
  return p;
}

/** Creates the hosted Checkout page and returns its URL. */
export async function createCheckoutSession(
  env: AppEnv,
  params: URLSearchParams,
): Promise<string> {
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY ?? ""}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  const data = (await res.json()) as { url?: unknown };
  if (!res.ok || typeof data.url !== "string")
    throw new Error(`Stripe error ${res.status}: ${JSON.stringify(data)}`);
  return data.url;
}

/** Pages of open checkouts read when a painting sells (100 each). Five
 * keeps a sale's Worker well inside its ~50 outbound requests, with room
 * for the git commit and the email. */
const MAX_LIST_PAGES = 5;
/** Cap competing sessions expired in one webhook invocation so Worker subrequest
 * limits aren't exceeded even during an abnormal spike. */
const MAX_EXPIRE = 20;

/**
 * Closes every other open checkout for the same painting once it sells,
 * so a second buyer still on Stripe's page can't pay for it too. Never
 * throws: a failure is logged, and the sale itself already stands.
 */
export async function expireOtherSessions(
  env: AppEnv,
  painting: { slug: string; file: string; labelPath: string },
  keep: string,
): Promise<number> {
  const { slug, file, labelPath } = painting;
  if (!slug && !file && !labelPath) return 0;
  const auth = { Authorization: `Bearer ${env.STRIPE_SECRET_KEY ?? ""}` };
  try {
    // Every open checkout on the account, a page at a time: the painting's
    // can sit past the first hundred.
    type Listed = { id?: unknown; metadata?: Record<string, unknown> };
    const others: Listed[] = [];
    let after = "";
    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      const res = await fetch(
        "https://api.stripe.com/v1/checkout/sessions?status=open&limit=100" +
          (after === "" ? "" : `&starting_after=${encodeURIComponent(after)}`),
        { headers: auth },
      );
      if (!res.ok) throw new Error(`Stripe list ${res.status}`);
      const data = (await res.json()) as {
        data?: Listed[];
        has_more?: unknown;
      };
      const rows = data.data ?? [];
      others.push(
        ...rows.filter((s) => {
          if (typeof s.id !== "string" || s.id === keep) return false;
          // Never fall back to the title when a permanent label disagrees.
          const otherLabel = s.metadata?.["painting_label"];
          if (labelPath || otherLabel)
            return !!labelPath && otherLabel === labelPath;
          const otherFile = s.metadata?.["painting_file"];
          if (otherFile) return otherFile === file;
          return !!slug && s.metadata?.["painting_slug"] === slug;
        }),
      );
      const last = rows.at(-1)?.id;
      if (data.has_more !== true || typeof last !== "string") break;
      after = last;
    }
    const target = others.slice(0, MAX_EXPIRE);
    if (others.length > MAX_EXPIRE) {
      await logEvent(env, {
        level: "warn",
        event: "sale.expire_capped",
        message: `Capped checkout session expirations at ${MAX_EXPIRE} of ${others.length}`,
        detail: { slug, total: others.length, capped: MAX_EXPIRE },
      });
    }
    await Promise.all(
      target.map((s) =>
        fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(String(s.id))}/expire`,
          { method: "POST", headers: auth },
        ).then(async (r) => {
          if (!r.ok)
            await logEvent(env, {
              level: "warn",
              event: "sale.expire_refused",
              message: `Stripe answered ${r.status} to expiring a checkout`,
              detail: { session: String(s.id), status: r.status },
            });
        }),
      ),
    );
    return target.length;
  } catch (err) {
    await logEvent(env, {
      level: "warn",
      event: "sale.expire_threw",
      message: "Closing the painting's other checkouts threw",
      err,
      detail: { slug },
    });
    return 0;
  }
}

/** Five minutes, Stripe's default replay tolerance. */
const SIGNATURE_TOLERANCE_S = 300;

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time compare for equal-length hex strings. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks the Stripe-Signature header: "t=<unix>,v1=<hex>[,v1=…]", where v1
 * is HMAC-SHA256 of "<t>.<raw body>" keyed by the endpoint secret.
 * https://docs.stripe.com/webhooks#verify-manually
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSec: number,
): Promise<boolean> {
  if (header === null || secret === "") return false;
  let t = "";
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2);
    if (k === "t" && v !== undefined) t = v;
    if (k === "v1" && v !== undefined) sigs.push(v);
  }
  const ts = Number(t);
  if (!Number.isInteger(ts) || sigs.length === 0) return false;
  if (Math.abs(nowSec - ts) > SIGNATURE_TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = hex(
    await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${t}.${payload}`),
    ),
  );
  return sigs.some((s) => safeEqual(s, mac));
}

/** Events that mean the money is in: card payments complete paid, and
 * delayed methods follow with async_payment_succeeded. */
export function isPaidSale(event: StripeEvent): boolean {
  const s = event.data.object;
  if (event.type === "checkout.session.async_payment_succeeded") return true;
  return (
    event.type === "checkout.session.completed" && s.payment_status === "paid"
  );
}

const money = (cents: number | null | undefined): string =>
  formatPriceCAD(cents ?? 0);

// A buyer can send a gift to a different person. Never fill gaps in
// shipping details with the name or address used for payment.
function shippingLines(
  name: string | null | undefined,
  a: StripeAddress,
): string[] {
  if (
    !name?.trim() ||
    !a?.line1?.trim() ||
    !a.city?.trim() ||
    !a.state?.trim() ||
    !a.postal_code?.trim() ||
    !a.country?.trim()
  )
    return [
      "Please confirm the shipping name and address with the buyer before shipping.",
    ];
  return [
    "Ship to:",
    name,
    a.line1,
    ...(a.line2 ? [a.line2] : []),
    `${a.city} ${a.state} ${a.postal_code}`,
    a.country,
  ];
}

const saleNote = {
  marked:
    "The painting is now marked sold on the website. Reply to this email to reach the buyer.",
  duplicate:
    "This payment was already recorded. Please check whether you shipped this order before sending it.",
  relisted:
    "This earlier payment was already recorded. The painting was listed as available again. Check the order in Stripe before shipping. The listing hasn’t been changed.",
  alreadySold:
    "This painting was already marked sold. If someone else bought it first, refund this buyer in the Stripe dashboard.",
  replaced:
    "The listing has changed since checkout. Nothing was marked sold. Check which painting the buyer ordered before shipping.",
  unmarked:
    "The website couldn't mark it sold by itself — open it in the studio and tick Sold, so nobody else buys it. Reply to this email to reach the buyer.",
};

export type SaleStatus = keyof typeof saleNote;

/** The artist's sale email: who bought what, and where to ship it. */
export function saleEmail(
  event: StripeEvent,
  status: SaleStatus,
): { subject: string; text: string } {
  const s = event.data.object;
  const title = s.metadata?.["painting_title"] ?? "a painting";
  const buyer = s.customer_details;
  const ship = s.collected_information?.shipping_details ?? s.shipping_details;
  const lines = [
    `${buyer?.name ?? "Someone"} (${buyer?.email ?? "no email"}) bought "${title}".`,
    `Paid: ${money(s.amount_total)}` +
      ((s.total_details?.amount_tax ?? 0) > 0
        ? ` (includes ${money(s.total_details?.amount_tax)} tax)`
        : ""),
    buyer?.phone !== null && buyer?.phone !== undefined
      ? `Phone: ${buyer.phone}`
      : "",
    "",
    ...shippingLines(ship?.name, ship?.address),
    "",
    saleNote[status],
    s.livemode === true ? "" : "(Stripe test mode: no real money moved.)",
  ];
  return {
    subject: `${status === "alreadySold" || status === "replaced" || status === "relisted" ? "Check this sale" : "Sold"}: "${title}"`,
    text: lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n"),
  };
}
