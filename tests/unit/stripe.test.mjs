import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  checkoutParams,
  isPaidSale,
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
  labelPath: "/q/0be21ccea069524d",
  title: "Night Reeds",
  priceCents: 14000,
  sold: false,
  file: "src/content/paintings/2122x2118.md",
};
const catalog = [item, { ...item, slug: "gone", title: "Gone", sold: true }];

const purchase = {
  slug: item.slug,
  labelPath: item.labelPath,
  title: item.title,
  priceCents: item.priceCents,
};

it("drops malformed catalog rows", () => {
  const rows = parseCatalog({
    paintings: [item, { slug: "bad", priceCents: -1 }],
  });
  assert.deepEqual(
    rows.map((row) => row.slug),
    [item.slug],
  );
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
    assert.equal(p.get("metadata[painting_label]"), item.labelPath);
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
    assert.equal(p.get("cancel_url"), "https://barbart.ca/q/0be21ccea069524d");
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
      "https://barbart.ca/fr/q/0be21ccea069524d",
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
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** GitHub + Resend stub. Records commits and emails. */
function stubServices(fileMd, opts = {}) {
  const calls = { blobs: [], trees: [], emails: [], expired: [], order: [] };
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
      calls.order.push("email");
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
        data: opts.open ?? [
          { id: "cs_test_1", metadata: { painting_slug: "night-reeds" } },
          { id: "cs_other", metadata: { painting_slug: "night-reeds" } },
          { id: "cs_else", metadata: { painting_slug: "shoreline" } },
        ],
      });
    const expire = u.match(/checkout\/sessions\/([^/]+)\/expire$/);
    if (expire !== null) {
      calls.order.push("expire");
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
    const [{ subject, text, to, reply_to }] = calls.emails;
    assert.equal(to[0], "artist@resend.dev");
    assert.equal(reply_to, "ada@resend.dev");
    assert.equal(subject, 'Sold: "Night Reeds"');
    assert.match(text, /Ada Buyer \(ada@resend\.dev\) bought "Night Reeds"/);
    assert.match(text, /Paid: \$147 CAD \(includes \$7 CAD tax\)/);
    assert.match(text, /now marked sold/);
    assert.match(text, /1 Main St\nCalgary AB T2P 1J9\nCA/);
    assert.match(text, /test mode/);
    assert.deepEqual(calls.order, ["email", "expire"]);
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
  it("closes competing checkouts twice even if the artist's email needs a retry", async (t) => {
    const calls = stubServices(md, { emailDown: true });
    const background = [];
    const res = await webhook({
      request: webhookRequest(paidEvent()),
      env,
      waitUntil: (task) => background.push(task),
    });
    assert.equal(res.status, 500);
    assert.equal(calls.commitMessage, "Sold online: Night Reeds");
    assert.deepEqual(calls.expired, ["cs_other"]);
    t.mock.timers.tick(20_000);
    await Promise.all(background);
    assert.deepEqual(calls.expired, ["cs_other", "cs_other"]);
  });
  it("asks for a shipping address instead of using the buyer's address for another recipient", async () => {
    const calls = stubServices(md);
    const event = paidEvent({
      customer_details: {
        name: "Buyer",
        email: "buyer@local.test",
        address: {
          line1: "1 Buyer Street",
          city: "Toronto",
          state: "ON",
          postal_code: "M5V 1J9",
          country: "CA",
        },
      },
      collected_information: {
        shipping_details: { name: "Recipient", address: null },
      },
    });
    const res = await webhook({ request: webhookRequest(event), env });
    assert.equal(res.status, 200);
    assert.match(calls.emails[0].text, /confirm the shipping/i);
    assert.doesNotMatch(calls.emails[0].text, /1 Buyer Street|Ship to:/);
    const old = paidEvent().data.object.collected_information.shipping_details;
    const legacy = paidEvent({
      ...event.data.object,
      collected_information: null,
      shipping_details: old,
    });
    await webhook({ request: webhookRequest(legacy), env });
    assert.match(calls.emails[1].text, /Ship to:\nAda Buyer\n1 Main St/);
  });
  it("follows a renamed work across checkouts but never marks a replacement sold", async () => {
    const paid = paidEvent();
    const metadata = paid.data.object.metadata;
    metadata.painting_label = item.labelPath;
    const open = [
      {
        id: "cs_renamed",
        metadata: { ...metadata, painting_slug: "new-title" },
      },
      {
        id: "cs_replacement",
        metadata: { ...metadata, painting_label: "/q/1111111111111111" },
      },
    ];
    const renamed = stubServices(md.replace("Night Reeds", "New Title"), {
      open,
    });
    await webhook({ request: webhookRequest(paid), env });
    assert.equal(renamed.trees.length, 1);
    assert.deepEqual(renamed.expired, ["cs_renamed"]);
    const other = stubServices(
      md.replace("title:", 'uploadId: "another"\ntitle:'),
      { open },
    );
    await webhook({ request: webhookRequest(paid), env });
    assert.equal(other.trees.length, 0);
    assert.match(other.emails[0].subject, /^Check this sale/);
    assert.match(other.emails[0].text, /Nothing was marked sold/);
    assert.deepEqual(other.expired, ["cs_renamed"]);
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
    assert.doesNotMatch(calls.emails[0].text, /now marked sold/);
  });
  it("doesn't commit twice, and flags the double sale", async () => {
    const calls = stubServices(markSold(md));
    const res = await webhook({ request: webhookRequest(paidEvent()), env });
    assert.deepEqual(await res.json(), { ok: true, alreadySold: true });
    assert.equal(calls.trees.length, 0);
    assert.match(calls.emails[0].subject, /^Check this sale/);
    assert.match(calls.emails[0].text, /refund this buyer/);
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
  it("keeps a relisted painting and its new checkouts open on an old sale retry", async () => {
    // The studio's Sold checkbox leaves the last session on the file.
    const relisted = markSold(md, "cs_test_1").replace(
      "sold: true",
      "sold: false",
    );
    const calls = stubServices(relisted);
    const background = [];
    const res = await webhook({
      request: webhookRequest(paidEvent()),
      env,
      waitUntil: (task) => background.push(task),
    });
    assert.deepEqual(await res.json(), { ok: true, duplicate: true });
    assert.equal(calls.trees.length, 0);
    assert.deepEqual(calls.expired, []);
    assert.equal(background.length, 0);
    assert.match(calls.emails[0].subject, /^Check this sale/);
    assert.match(calls.emails[0].text, /listed as available again/);
    // A different paid session for the relisted work still marks it sold.
    const next = await webhook({
      request: webhookRequest(paidEvent({ id: "cs_new" })),
      env,
    });
    assert.equal(next.status, 200);
    assert.match(calls.trees[0].tree[0].content, /^soldSession: "cs_new"$/m);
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

  it("refuses cross-site or headerless checkout requests when active", async () => {
    for (const headers of [
      {},
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.example" },
    ]) {
      const res = await post(purchase, {}, headers);
      assert.equal(res.status, 403);
    }
  });
  it("sends the catalog price and artwork type to Stripe and returns its page", async () => {
    let sent = null;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.stripe.com/v1/checkout/sessions");
      sent = new URLSearchParams(init.body);
      return new Response(
        JSON.stringify({ url: "https://checkout.stripe.com/c/pay/x" }),
      );
    };
    const res = await post({ ...purchase, print: true });
    assert.deepEqual(await res.json(), {
      url: "https://checkout.stripe.com/c/pay/x",
    });
    assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "14000");
    const description = "line_items[0][price_data][product_data][description]";
    assert.match(sent.get(description), /Original painting/);
    const printCatalog = {
      paintings: [{ ...item, print: true }],
      languages: ["fr"],
    };
    const printOrder = await post(
      { ...purchase, print: false, locale: "fr" },
      { ASSETS: { fetch: async () => Response.json(printCatalog) } },
    );
    assert.equal(printOrder.status, 200);
    assert.equal(sent.get(description), "Tirage");
    assert.equal(
      sent.get("line_items[0][price_data][product_data][name]"),
      item.title,
    );
    assert.equal(
      sent.get("payment_intent_data[description]"),
      "Print: Night Reeds",
    );
  });
  it("rejects mismatched, sold and unknown listings before contacting Stripe", async () => {
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      return new Response(null, { status: 500 });
    };
    for (const [changes, status] of [
      [{ labelPath: "/q/1111111111111111" }, 409],
      [{ labelPath: undefined }, 409],
      [{ priceCents: 1 }, 409],
      [{ title: "Another painting" }, 409],
      [{ slug: "gone", title: "Gone" }, 409],
      [{ slug: "unknown" }, 404],
    ]) {
      const res = await post({ ...purchase, ...changes });
      assert.equal(res.status, status, JSON.stringify(changes));
    }
    assert.deepEqual(calls, []);
  });

  it("answers a French buyer in French if the painting just sold or changed", async () => {
    const sold = await post({
      ...purchase,
      slug: "gone",
      title: "Gone",
      locale: "fr",
    });
    assert.equal(sold.status, 409);
    assert.equal((await sold.json()).error, "Cette œuvre a trouvé preneur.");
    const changed = await post({
      ...purchase,
      priceCents: 13000,
      locale: "fr",
    });
    assert.equal(changed.status, 409);
    assert.match((await changed.json()).error, /Le paiement/);
  });

  it("checks git for repriced, hidden, deleted or sold work before payment", async () => {
    const git = { GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" };
    for (const [reason, file, status] of [
      ["replaced", md.replace("title:", 'uploadId: "new"\ntitle:'), 409],
      ["renamed", md.replace("Night Reeds", "Moonlit Reeds"), 409],
      ["repriced", md.replace("price: 140", "price: 160"), 409],
      ["draft", md.replace("sold: false", "sold: false\ndraft: true"), 404],
      ["trash", md.replace("sold: false", "sold: false\ntrash: true"), 404],
      ["deleted", null, 404],
      ["sold", markSold(md), 409],
    ]) {
      stubServices(file);
      assert.equal((await post(purchase, git)).status, status, reason);
    }
  });

  it("stays off unless checkout, sale recording and email are configured", async () => {
    for (const key of [
      "ENABLE_STRIPE",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "RESEND_API_KEY",
      "ARTIST_INBOX",
    ]) {
      assert.equal((await post(purchase, { [key]: "" })).status, 501, key);
    }
  });
});
