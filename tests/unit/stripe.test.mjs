import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  checkoutParams,
  findSellable,
  isPaidSale,
  saleEmail,
  verifyStripeSignature,
} from "../../functions/_lib/stripe.ts";
import {
  parseCatalog,
  parseStripeEvent,
} from "../../functions/_lib/validation.ts";
import { onRequestPost as webhook } from "../../functions/api/stripe-webhook.ts";
import { onRequestPost as checkout } from "../../functions/api/checkout.ts";
import { markSold } from "../../src/lib/painting-edit.ts";

const item = {
  slug: "night-reeds",
  title: "Night Reeds",
  priceCents: 14000,
  sold: false,
  file: "src/content/paintings/2122x2118.md",
};
const catalog = [item, { ...item, slug: "gone", title: "Gone", sold: true }];

describe("findSellable", () => {
  it("accepts the built title and price", () => {
    const r = findSellable(catalog, {
      slug: "night-reeds",
      title: "Night Reeds",
      priceCents: 14000,
    });
    assert.equal(r.ok, true);
  });
  it("refuses a price the build doesn't have", () => {
    const r = findSellable(catalog, {
      slug: "night-reeds",
      title: "Night Reeds",
      priceCents: 100,
    });
    assert.deepEqual([r.ok, r.ok ? 0 : r.status], [false, 409]);
  });
  it("refuses sold and unknown paintings", () => {
    const sold = findSellable(catalog, {
      slug: "gone",
      title: "Gone",
      priceCents: 14000,
    });
    const unknown = findSellable(catalog, {
      slug: "x",
      title: "X",
      priceCents: 1,
    });
    assert.equal(sold.ok ? 0 : sold.status, 409);
    assert.equal(unknown.ok ? 0 : unknown.status, 404);
  });
  it("drops malformed catalog rows", () => {
    const rows = parseCatalog({
      paintings: [item, { slug: "bad", priceCents: -1 }],
    });
    assert.equal(rows.length, 1);
  });
});

describe("checkoutParams", () => {
  it("charges the built price in CAD and ships to Canada and the US", () => {
    const p = checkoutParams(item, "https://barbart.ca", {
      tax: false,
      nowSec: 1000,
    });
    assert.equal(p.get("line_items[0][price_data][unit_amount]"), "14000");
    assert.equal(p.get("line_items[0][price_data][currency]"), "cad");
    assert.equal(p.get("metadata[painting_file]"), item.file);
    assert.equal(
      p.get("shipping_address_collection[allowed_countries][0]"),
      "CA",
    );
    assert.equal(
      p.get("shipping_address_collection[allowed_countries][1]"),
      "US",
    );
    assert.equal(p.get("expires_at"), String(1000 + 31 * 60));
    assert.equal(
      p.get("success_url"),
      "https://barbart.ca/thanks?painting=night-reeds",
    );
    assert.equal(
      p.get("cancel_url"),
      "https://barbart.ca/paintings/night-reeds",
    );
    assert.equal(p.get("automatic_tax[enabled]"), null);
    // Cards only: delayed methods would leave it buyable for days.
    assert.equal(p.get("payment_method_types[0]"), "card");
    assert.equal(p.get("payment_method_types[1]"), null);
  });
  it("adds Stripe Tax on top of the price when switched on", () => {
    const p = checkoutParams(item, "https://barbart.ca", {
      tax: true,
      nowSec: 0,
    });
    assert.equal(p.get("automatic_tax[enabled]"), "true");
    assert.equal(p.get("line_items[0][price_data][tax_behavior]"), "exclusive");
    assert.equal(
      p.get("line_items[0][price_data][product_data][tax_code]"),
      "txcd_99999999",
    );
  });
  it("localizes Stripe return and cancel URLs for non-English buyers", () => {
    const p = checkoutParams(item, "https://barbart.ca", {
      tax: false,
      nowSec: 1000,
      locale: "fr",
    });
    assert.equal(
      p.get("success_url"),
      "https://barbart.ca/fr/thanks?painting=night-reeds",
    );
    assert.equal(
      p.get("cancel_url"),
      "https://barbart.ca/fr/paintings/night-reeds",
    );
  });
});

function sign(payload, secret, t) {
  const v1 = createHmac("sha256", secret)
    .update(`${t}.${payload}`)
    .digest("hex");
  return `t=${t},v1=${v1}`;
}

describe("verifyStripeSignature", () => {
  const secret = "whsec_test";
  it("accepts Stripe's signature", async () => {
    const header = sign("{}", secret, 5000);
    assert.equal(await verifyStripeSignature("{}", header, secret, 5000), true);
  });
  it("rejects a tampered body, a wrong secret, and an old timestamp", async () => {
    const header = sign("{}", secret, 5000);
    assert.equal(
      await verifyStripeSignature("{ }", header, secret, 5000),
      false,
    );
    assert.equal(
      await verifyStripeSignature("{}", header, "whsec_other", 5000),
      false,
    );
    assert.equal(
      await verifyStripeSignature("{}", header, secret, 5000 + 301),
      false,
    );
    assert.equal(await verifyStripeSignature("{}", null, secret, 5000), false);
  });
});

const md = `---\ntitle: "Night Reeds"\nprice: 140\nsold: false\n---\nReeds at dusk.\n`;

describe("markSold", () => {
  it("flips sold and keeps the rest", () => {
    assert.equal(markSold(md), md.replace("sold: false", "sold: true"));
  });
});

function paidEvent(overrides = {}) {
  return {
    id: "evt_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        payment_status: "paid",
        amount_total: 14700,
        currency: "cad",
        livemode: false,
        metadata: {
          painting_slug: item.slug,
          painting_title: item.title,
          painting_file: item.file,
        },
        total_details: { amount_tax: 700 },
        customer_details: {
          name: "Ada Buyer",
          email: "ada@resend.dev",
          phone: "+14035550100",
          address: null,
        },
        collected_information: {
          shipping_details: {
            name: "Ada Buyer",
            address: {
              line1: "1 Main St",
              line2: null,
              city: "Calgary",
              state: "AB",
              postal_code: "T2P 1J9",
              country: "CA",
            },
          },
        },
        ...overrides,
      },
    },
  };
}

describe("sale events", () => {
  it("counts paid checkouts and async successes only", () => {
    assert.equal(isPaidSale(parseStripeEvent(paidEvent())), true);
    assert.equal(
      isPaidSale(parseStripeEvent(paidEvent({ payment_status: "unpaid" }))),
      false,
    );
    const asyncOk = {
      ...paidEvent({ payment_status: "unpaid" }),
      type: "checkout.session.async_payment_succeeded",
    };
    assert.equal(isPaidSale(parseStripeEvent(asyncOk)), true);
  });
  it("emails who bought what and where to ship it", () => {
    const { subject, text } = saleEmail(parseStripeEvent(paidEvent()), {
      alreadySold: false,
      marked: true,
    });
    assert.equal(subject, 'Sold: "Night Reeds"');
    assert.match(text, /Ada Buyer \(ada@resend\.dev\) bought "Night Reeds"/);
    assert.match(text, /Paid: \$147 CAD \(includes \$7 CAD tax\)/);
    assert.match(text, /now marked sold/);
    assert.match(text, /1 Main St\nCalgary AB T2P 1J9\nCA/);
    assert.match(text, /test mode/);
  });
  it("warns when the painting was already sold", () => {
    const { subject, text } = saleEmail(parseStripeEvent(paidEvent()), {
      alreadySold: true,
      marked: false,
    });
    assert.equal(subject, 'Check this sale: "Night Reeds"');
    assert.match(text, /refund this buyer/);
  });
  it("tells her to mark it sold when the site couldn't", () => {
    const { text } = saleEmail(parseStripeEvent(paidEvent()), {
      alreadySold: false,
      marked: false,
    });
    assert.match(text, /tick Sold/);
    assert.doesNotMatch(text, /now marked sold/);
  });
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** GitHub + Resend stub. Records commits and emails. */
function stubServices(fileMd, opts = {}) {
  const calls = { blobs: [], trees: [], emails: [], expired: [] };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    const ok = (data) => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => data,
      text: async () => "",
    });
    const refused = (status) => ({
      ...ok({}),
      ok: false,
      status,
      text: async () => "refused",
    });
    calls.reads = (calls.reads ?? 0) + (u.includes("/contents/") ? 1 : 0);
    // Files are read with GitHub's raw media type.
    if (u.includes("/contents/"))
      return fileMd === null
        ? new Response("", { status: 404 })
        : new Response(fileMd);
    if (opts.gitDown === true && u.includes("api.github.com"))
      return refused(500);
    if (u.includes("/git/ref/heads/")) return ok({ object: { sha: "base" } });
    if (u.includes("/git/commits/base")) return ok({ tree: { sha: "tree0" } });
    if (u.endsWith("/git/blobs")) {
      calls.blobs.push(body);
      return ok({ sha: `blob${calls.blobs.length}` });
    }
    if (u.endsWith("/git/trees")) {
      calls.trees.push(body);
      return ok({ sha: "tree1" });
    }
    if (u.endsWith("/git/commits")) {
      calls.commitMessage = body.message;
      return ok({ sha: "c1" });
    }
    if (u.includes("/git/refs/heads/")) {
      // Another sale of this painting landed between the read and the
      // update: GitHub refuses it, and the file now reads sold.
      if (opts.raceTo !== undefined && !calls.raced) {
        calls.raced = true;
        fileMd = opts.raceTo;
        return refused(422);
      }
      calls.updated = (calls.updated ?? 0) + 1;
      return ok({});
    }
    if (u === "https://api.resend.com/emails") {
      calls.emails.push(body);
      if (opts.emailDown === true)
        return { ...ok({}), ok: false, status: 500, text: async () => "down" };
      return ok({ id: "e1" });
    }
    // Other buyers still on Stripe's page: one for this painting, one not.
    if (
      opts.pagedSessions === true &&
      u.startsWith("https://api.stripe.com/v1/checkout/sessions?status=open")
    )
      return u.includes("starting_after=cs_else")
        ? ok({
            data: [
              { id: "cs_late", metadata: { painting_slug: "night-reeds" } },
            ],
            has_more: false,
          })
        : ok({
            data: [
              { id: "cs_test_1", metadata: { painting_slug: "night-reeds" } },
              { id: "cs_else", metadata: { painting_slug: "shoreline" } },
            ],
            has_more: true,
          });
    if (u.startsWith("https://api.stripe.com/v1/checkout/sessions?status=open"))
      return ok({
        data: [
          { id: "cs_test_1", metadata: { painting_slug: "night-reeds" } },
          { id: "cs_other", metadata: { painting_slug: "night-reeds" } },
          { id: "cs_else", metadata: { painting_slug: "shoreline" } },
        ],
      });
    const expire = u.match(/checkout\/sessions\/([^/]+)\/expire$/);
    if (expire !== null) {
      calls.expired.push(expire[1]);
      return ok({});
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  return calls;
}

const env = {
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  GITHUB_TOKEN: "t",
  GITHUB_REPO: "o/r",
  GITHUB_BRANCH: "main",
  RESEND_API_KEY: "re_x",
  ARTIST_INBOX: "artist@resend.dev",
};

function webhookRequest(event, secret = "whsec_test") {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  return new Request("https://barbart.ca/api/stripe-webhook", {
    method: "POST",
    headers: { "stripe-signature": sign(payload, secret, t) },
    body: payload,
  });
}

describe("POST /api/stripe-webhook", () => {
  // Each paid sale schedules a second sweep past the checkout cache's
  // lifetime. Keep it inside the test while the Stripe stub is installed.
  beforeEach((t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
  });

  it("marks the sale, emails the artist and closes competing checkouts twice", async (t) => {
    const calls = stubServices(md);
    const background = [];
    const res = await webhook({
      request: webhookRequest(paidEvent()),
      env,
      waitUntil(task) {
        background.push(task);
      },
    });
    assert.equal(res.status, 200);
    assert.equal(calls.commitMessage, "Sold online: Night Reeds");
    // Text goes inline in the tree, as literal text: no blob upload.
    assert.equal(calls.blobs.length, 0);
    const written = calls.trees[0].tree[0].content;
    assert.match(written, /^sold: true$/m);
    assert.match(written, /^soldSession: "cs_test_1"$/m);
    assert.equal(calls.trees[0].tree[0].path, item.file);
    assert.equal(calls.emails[0].to[0], "artist@resend.dev");
    assert.equal(calls.emails[0].reply_to, "ada@resend.dev");
    // Nobody else still on Stripe's page can pay for it now.
    assert.deepEqual(calls.expired, ["cs_other"]);
    assert.equal(background.length, 1);
    t.mock.timers.tick(19_999);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls.expired, ["cs_other"]);
    t.mock.timers.tick(1);
    await Promise.all(background);
    assert.deepEqual(calls.expired, ["cs_other", "cs_other"]);
  });
  it("answers 500 when the sale email fails, so Stripe tries again", async () => {
    const calls = stubServices(md, { emailDown: true });
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.equal(res.status, 500);
    assert.equal(calls.commitMessage, "Sold online: Night Reeds");
  });
  it("keeps an unreadable checkout event for a retry", async () => {
    stubServices(md);
    const res = await webhook({
      request: webhookRequest({
        id: "evt_2",
        type: "checkout.session.completed",
        data: { object: { surprise: true } },
      }),
      env,
    });
    assert.equal(res.status, 500);
  });
  it("still says when it couldn't mark the painting sold", async () => {
    const calls = stubServices(md);
    const res = await webhook({
      request: webhookRequest(paidEvent()),
      env: { ...env, GITHUB_REPO: "" },
    });
    assert.equal(res.status, 200);
    assert.match(calls.emails[0].text, /tick Sold/);
  });
  it("doesn't commit twice, and flags the double sale", async () => {
    const calls = stubServices(markSold(md));
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.deepEqual(await res.json(), { ok: true, alreadySold: true });
    assert.equal(calls.trees.length, 0);
    assert.match(calls.emails[0].subject, /^Check this sale/);
  });
  it("answers a repeat delivery with the sale email, not a warning", async () => {
    // Stripe only repeats a delivery that got an error, like a failed email.
    const calls = stubServices(markSold(md, "cs_test_1"));
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.deepEqual(await res.json(), { ok: true, duplicate: true });
    assert.equal(calls.trees.length, 0);
    assert.equal(calls.emails.length, 1);
    assert.match(calls.emails[0].subject, /^Sold: /);
  });
  it("rejects unsigned requests", async () => {
    const calls = stubServices(md);
    const res = await webhook({
      request: webhookRequest(paidEvent(), "whsec_wrong"),
      env,
    });
    assert.equal(res.status, 400);
    assert.equal(calls.trees.length, 0);
  });
  it("reads again when another sale lands first, and flags the double sale", async () => {
    const calls = stubServices(md, { raceTo: markSold(md, "cs_first") });
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.deepEqual(await res.json(), { ok: true, alreadySold: true });
    assert.equal(calls.updated ?? 0, 0);
    assert.equal(calls.reads, 2);
    assert.match(calls.emails[0].subject, /^Check this sale/);
  });
  it("closes other checkouts even when GitHub is down", async () => {
    const calls = stubServices(md, { gitDown: true });
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.equal(res.status, 500);
    assert.deepEqual(calls.expired, ["cs_other"]);
  });
  it("closes checkouts past the first page of Stripe's list", async () => {
    const calls = stubServices(md, { pagedSessions: true });
    await webhook({ request: webhookRequest(paidEvent()), env });
    assert.deepEqual(calls.expired, ["cs_late"]);
  });
  it("caps competing session expirations at 20 per webhook call", async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      id: `cs_extra_${i}`,
      metadata: { painting_slug: "night-reeds" },
    }));
    const calls = stubServices(md);
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (
        String(url).startsWith(
          "https://api.stripe.com/v1/checkout/sessions?status=open",
        )
      ) {
        return new Response(JSON.stringify({ data: many, has_more: false }));
      }
      return origFetch(url, init);
    };
    const runs = [];
    const db = {
      prepare: (sql) => ({
        bind: (...v) => ({
          run: async () => {
            runs.push({ sql, v });
            return { success: true };
          },
          first: async () => null,
        }),
      }),
    };
    const quiet = console.warn;
    console.warn = () => {};
    try {
      const res = await webhook({
        request: webhookRequest(paidEvent()),
        env: { ...env, DB: db },
      });
      assert.equal(res.status, 200);
      assert.equal(calls.expired.length, 20);
      assert.ok(runs.some((r) => r.v.includes("sale.expire_capped")));
    } finally {
      console.warn = quiet;
    }
  });
  it("emails the artist before closing competing checkouts on normal sales", async () => {
    const calls = stubServices(md);
    const order = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url) === "https://api.resend.com/emails") order.push("email");
      if (/\/expire$/.test(String(url))) order.push("expire");
      return origFetch(url, init);
    };
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.equal(res.status, 200);
    assert.deepEqual(order, ["email", "expire"]);
    assert.deepEqual(calls.expired, ["cs_other"]);
  });
  it("says it's unconfigured without a webhook secret", async () => {
    const calls = stubServices(md);
    const res = await webhook({
      request: webhookRequest(paidEvent()),
      env: { ...env, STRIPE_WEBHOOK_SECRET: "" },
    });
    // Switched off (501), which Stripe still retries once it's set.
    assert.equal(res.status, 501);
    assert.equal(calls.trees.length, 0);
  });
  it("ignores unpaid sessions", async () => {
    const calls = stubServices(md);
    const res = await webhook({
      request: webhookRequest(paidEvent({ payment_status: "unpaid" })),
      env,
    });
    assert.deepEqual(await res.json(), { ignored: true });
    assert.equal(calls.trees.length, 0);
  });
});

describe("POST /api/checkout", () => {
  const assets = {
    fetch: async () => new Response(JSON.stringify({ paintings: catalog })),
  };
  const post = (
    body,
    extra = {},
    headers = { "sec-fetch-site": "same-origin" },
  ) =>
    checkout({
      request: new Request("https://barbart.ca/api/checkout", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
      env: {
        ENABLE_STRIPE: "true",
        STRIPE_SECRET_KEY: "sk_test_x",
        STRIPE_WEBHOOK_SECRET: "whsec_x",
        RESEND_API_KEY: "re_x",
        ARTIST_INBOX: "artist@example.com",
        ASSETS: assets,
        ...extra,
      },
    });

  it("is off until Stripe is switched on", async () => {
    const res = await checkout({
      request: new Request("https://barbart.ca/api/checkout", {
        method: "POST",
        body: "{}",
      }),
      env: { ASSETS: assets },
    });
    assert.equal(res.status, 501);
  });
  it("refuses cross-site or headerless checkout requests when active", async () => {
    for (const headers of [
      {},
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.example" },
    ]) {
      const res = await post(
        { slug: "night-reeds", title: "Night Reeds", priceCents: 14000 },
        {},
        headers,
      );
      assert.equal(res.status, 403);
    }
  });
  it("sends the built price to Stripe and returns its page", async () => {
    let sent = null;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.stripe.com/v1/checkout/sessions");
      sent = new URLSearchParams(init.body);
      return new Response(
        JSON.stringify({ url: "https://checkout.stripe.com/c/pay/x" }),
      );
    };
    const res = await post({
      slug: "night-reeds",
      title: "Night Reeds",
      priceCents: 14000,
    });
    assert.deepEqual(await res.json(), {
      url: "https://checkout.stripe.com/c/pay/x",
    });
    assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "14000");
  });
  it("refuses a browser-made price before calling Stripe", async () => {
    globalThis.fetch = async () => {
      throw new Error("Stripe must not be called");
    };
    const res = await post({
      slug: "night-reeds",
      title: "Night Reeds",
      priceCents: 1,
    });
    assert.equal(res.status, 409);
  });
  it("refuses a painting taken down or repriced since the build", async () => {
    stubServices(md.replace("price: 140", "price: 160"));
    const repriced = await post(
      { slug: "night-reeds", title: "Night Reeds", priceCents: 14000 },
      { GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" },
    );
    assert.equal(repriced.status, 409);
    stubServices(md.replace("sold: false", "sold: false\ndraft: true"));
    const drafted = await post(
      { slug: "night-reeds", title: "Night Reeds", priceCents: 14000 },
      { GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" },
    );
    assert.equal(drafted.status, 404);
  });
  it("stays off without the webhook secret or the sale email", async () => {
    for (const off of [
      { STRIPE_WEBHOOK_SECRET: "" },
      { RESEND_API_KEY: "" },
      { ARTIST_INBOX: "" },
    ]) {
      const res = await post(
        { slug: "night-reeds", title: "Night Reeds", priceCents: 14000 },
        off,
      );
      assert.equal(res.status, 501);
    }
  });
  it("refuses a painting deleted since the build", async () => {
    stubServices(null);
    const res = await post(
      { slug: "night-reeds", title: "Night Reeds", priceCents: 14000 },
      { GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" },
    );
    assert.equal(res.status, 404);
  });
  it("refuses a painting git already marks sold", async () => {
    stubServices(markSold(md));
    const res = await post(
      { slug: "night-reeds", title: "Night Reeds", priceCents: 14000 },
      { GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" },
    );
    assert.equal(res.status, 409);
  });
});
