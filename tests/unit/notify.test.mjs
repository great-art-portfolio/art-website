import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isConfirmedContact,
  emailDescription,
  listSegmentContacts,
  paintingAlertEmail,
  resolveBroadcastCopy,
  sendCollectorBroadcast,
  sendSegmentBroadcast,
  sendSiteEmail,
  syncContactRemoved,
  syncContactSubscribed,
} from "../../functions/_lib/notify.ts";

const realFetch = globalThis.fetch;
let calls = [];
afterEach(() => {
  globalThis.fetch = realFetch;
  calls = [];
});

function stubFetch(handler) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
}

const okRes = () => ({ ok: true, status: 200, text: async () => "" });
const failRes = () => ({ ok: false, status: 400, text: async () => "bad" });

const fullEnv = {
  RESEND_API_KEY: "re_test",
  RESEND_SEGMENT_ID: "seg_123",
  ARTIST_INBOX: "studio@example.com",
  ARTIST_SENDER: "Gallery <studio@example.com>",
};

it("limits custom broadcast copy and fills in only the missing field", () => {
  const site = "https://barbart.ca";
  const title = resolveBroadcastCopy(site, "s".repeat(300), "");
  assert.equal(title.subject, "s".repeat(200));
  assert.ok(title.body.includes(site));
  const body = resolveBroadcastCopy(site, "", "x".repeat(2500));
  assert.ok(body.subject.trim());
  assert.equal(body.body, "x".repeat(2000));
});

describe("paintingAlertEmail", () => {
  const painting = {
    slug: "prairie-moon",
    labelPath: "/q/1234567890abcdef",
    title: "Prairie <Moon>",
    priceCents: 14000,
    sold: false,
    medium: "Acrylic on canvas",
    widthIn: 24,
    heightIn: 36,
    depthIn: null,
    description: "A pale moon.\n\nWarm and grounded.",
    alt: "",
  };

  it("shows the photo, title, price, size and her words", () => {
    const { subject, text, html } = paintingAlertEmail(
      "https://barbart.ca",
      painting,
    );
    assert.equal(subject, "New painting: Prairie <Moon>");
    assert.ok(text.includes("$140 CAD · Acrylic on canvas · 24 × 36 in"));
    assert.ok(text.includes("See it: https://barbart.ca/q/1234567890abcdef"));
    assert.ok(text.includes("{{{RESEND_UNSUBSCRIBE_URL}}}"));
    assert.ok(
      html.includes(
        'src="https://barbart.ca/api/painting-image?label=%2Fq%2F1234567890abcdef"',
      ),
    );
    assert.ok(html.includes("Prairie &lt;Moon&gt;"));
    assert.ok(
      html.includes(
        '<p style="font-size:16px;line-height:1.6;margin:0 0 16px;">Warm and grounded.</p>',
      ),
    );
    assert.ok(html.includes("See it on the site"));
  });

  it("says Sold instead of a price", () => {
    const { text } = paintingAlertEmail("https://barbart.ca", {
      ...painting,
      sold: true,
    });
    assert.ok(text.includes("Sold · Acrylic"));
    assert.ok(!text.includes("$140"));
  });
});

it("shortens long email descriptions at a sentence or word boundary", () => {
  const long = `${"Word ".repeat(30).trim()}. ${"More ".repeat(200)}`;
  const out = emailDescription(long, 200);
  assert.equal(out.length, 1);
  assert.ok(out[0].endsWith("Word."));
  const short = emailDescription("a ".repeat(400), 50);
  assert.ok(short[0].endsWith("…"));
  assert.ok(short[0].length <= 51);
});

describe("sendSegmentBroadcast", () => {
  it("sends nothing if any delivery setting is missing", async () => {
    stubFetch(okRes);
    for (const key of ["RESEND_API_KEY", "RESEND_SEGMENT_ID", "ARTIST_INBOX"]) {
      assert.equal(
        await sendSegmentBroadcast(
          { ...fullEnv, [key]: "" },
          "https://barbart.ca",
        ),
        false,
        key,
      );
    }
    assert.equal(calls.length, 0);
  });

  it("retries once after a 429 rate-limit response and succeeds", async () => {
    let attempt = 0;
    stubFetch(() =>
      ++attempt === 1
        ? new Response("limited", {
            status: 429,
            headers: { "retry-after": "0.01" },
          })
        : okRes(),
    );
    assert.equal(
      await sendSegmentBroadcast(fullEnv, "https://barbart.ca"),
      true,
    );
    assert.equal(attempt, 2);
  });
});

describe("sendCollectorBroadcast", () => {
  const segmentList = (emails) =>
    Response.json({
      data: emails.map((email) => ({ email, unsubscribed: false })),
    });

  it("counts the list and sends one escaped broadcast to that segment", async () => {
    stubFetch((url) =>
      String(url).endsWith("/broadcasts")
        ? okRes()
        : segmentList(["a@local.test", "b@local.test"]),
    );
    const result = await sendCollectorBroadcast(
      fullEnv,
      "https://barbart.ca",
      "  Hello all  ",
      "Something <b>new</b>\nSecond line",
    );
    assert.deepEqual(result, { kind: "sent", total: 2 });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, "https://api.resend.com/broadcasts");
    const body = JSON.parse(calls[1].init.body);
    assert.equal(body.segment_id, fullEnv.RESEND_SEGMENT_ID);
    assert.equal(body.from, fullEnv.ARTIST_SENDER);
    assert.equal(body.reply_to, fullEnv.ARTIST_INBOX);
    assert.equal(body.send, true);
    assert.equal(body.subject, "Hello all");
    assert.ok(body.text.includes("Something <b>new</b>\nSecond line"));
    assert.doesNotMatch(body.html, /<b>new<\/b>/);
    assert.ok(
      body.html.includes("Something &lt;b&gt;new&lt;/b&gt;<br>Second line"),
    );
    assert.ok(body.text.includes("{{{RESEND_UNSUBSCRIBE_URL}}}"));
    assert.ok(body.html.includes('href="{{{RESEND_UNSUBSCRIBE_URL}}}"'));
    assert.doesNotMatch(body.text + body.html, /token=/);
  });

  it("distinguishes an empty list from a list that could not be read", async () => {
    for (const failed of [false, true]) {
      stubFetch(() => (failed ? failRes() : segmentList([])));
      const result = await sendCollectorBroadcast(
        fullEnv,
        "https://barbart.ca",
      );
      assert.deepEqual(result, {
        kind: failed ? "lookupFailed" : "empty",
        total: 0,
      });
    }
    assert.ok(!calls.some(({ url }) => url.includes("/broadcasts")));
  });

  it("reports failed delivery to a nonempty list for a missing inbox or rejected broadcast", async () => {
    stubFetch((url) =>
      url.endsWith("/broadcasts") ? failRes() : segmentList(["a@local.test"]),
    );
    for (const env of [fullEnv, { ...fullEnv, ARTIST_INBOX: "" }]) {
      const result = await sendCollectorBroadcast(env, "https://barbart.ca");
      assert.deepEqual(result, { kind: "refused", total: 1 });
    }
    assert.equal(
      calls.filter(({ url }) => url.endsWith("/broadcasts")).length,
      1,
    );
  });
});

it("transactional mail defaults a blank sender and omits blank reply_to", async () => {
  stubFetch(okRes);
  assert.equal(
    await sendSiteEmail(
      { ...fullEnv, ARTIST_SENDER: "  " },
      {
        to: ["buyer@example.com"],
        replyTo: "   ",
        subject: "Hi",
        text: "Hello",
      },
    ),
    true,
  );
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.from, "Gallery <onboarding@resend.dev>");
  assert.equal(Object.hasOwn(body, "reply_to"), false);
});

describe("listSegmentContacts", () => {
  it("follows the cursor and reads subscription status, skipping malformed rows", async () => {
    stubFetch((url) => {
      const after = new URL(url).searchParams.get("after");
      if (!after)
        return Response.json({
          data: [{ id: "c1", email: "a@local.test", unsubscribed: false }],
          has_more: true,
        });
      return Response.json({
        data: [
          {
            id: "c2",
            email: "b@local.test",
            unsubscribed: true,
            created_at: "2026-10-01 10:00:00",
          },
          { email: 42, unsubscribed: false },
        ],
        has_more: false,
      });
    });
    assert.deepEqual(await listSegmentContacts(fullEnv), [
      { email: "a@local.test", unsubscribed: false, createdAt: "" },
      {
        email: "b@local.test",
        unsubscribed: true,
        createdAt: "2026-10-01 10:00:00",
      },
    ]);
    assert.equal(new URL(calls[1].url).searchParams.get("after"), "c1");
  });
});

describe("isConfirmedContact", () => {
  it("is true only for subscribed addresses, case-insensitively", async () => {
    stubFetch(() =>
      Response.json({
        data: [
          { email: "a@local.test", unsubscribed: false },
          { email: "b@local.test", unsubscribed: true },
        ],
      }),
    );
    assert.equal(await isConfirmedContact(fullEnv, "A@LOCAL.TEST"), true);
    assert.equal(await isConfirmedContact(fullEnv, "b@local.test"), false);
    assert.equal(
      await isConfirmedContact(fullEnv, "unknown@local.test"),
      false,
    );
  });
});

describe("syncContactSubscribed", () => {
  it("switches an existing contact back on and into the segment", async () => {
    stubFetch((url) =>
      String(url) === "https://api.resend.com/contacts" ? failRes() : okRes(),
    );
    assert.equal(await syncContactSubscribed(fullEnv, "fan@example.com"), true);
    assert.equal(calls.length, 3);
    assert.equal(
      calls[1].url,
      "https://api.resend.com/contacts/fan%40example.com",
    );
    assert.equal(calls[1].init.method, "PATCH");
    assert.equal(JSON.parse(calls[1].init.body).unsubscribed, false);
    assert.equal(
      calls[2].url,
      "https://api.resend.com/contacts/fan%40example.com/segments/seg_123",
    );
  });

  it("reports failure when Resend refuses either update or segment add", async () => {
    stubFetch(() => failRes());
    assert.equal(
      await syncContactSubscribed(fullEnv, "fan@example.com"),
      false,
    );
    stubFetch((url, init) =>
      String(url).includes("/segments/")
        ? failRes()
        : init?.method === "PATCH"
          ? okRes()
          : failRes(),
    );
    assert.equal(
      await syncContactSubscribed(fullEnv, "fan@example.com"),
      false,
    );
  });
});

it("without a key or segment, contact operations stay local", async () => {
  stubFetch(okRes);
  for (const env of [{}, { ...fullEnv, RESEND_SEGMENT_ID: "" }]) {
    assert.deepEqual(await listSegmentContacts(env), []);
    assert.equal(await syncContactSubscribed(env, "fan@local.test"), false);
    assert.equal(await syncContactRemoved(env, "fan@local.test"), false);
  }
  assert.equal(calls.length, 0);
});
