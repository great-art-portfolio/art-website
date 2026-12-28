import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "../../functions/api/collectors.ts";
import { issueLinkToken } from "../../functions/_lib/collectors.ts";

/**
 * Endpoint wiring tested with mock contexts and a stubbed fetch instead of
 * live Resend. Extensionless imports resolve through the test-only loader.
 */

const realFetch = globalThis.fetch;
let calls = [];
afterEach(() => {
  globalThis.fetch = realFetch;
  calls = [];
});

function stubFetch(handler) {
  globalThis.fetch = async (url, init) => {
    // The spam check passes; the deployed site always has one.
    if (String(url).startsWith("https://challenges.cloudflare.com/"))
      return Response.json({ success: true, hostname: "barbart.ca" });
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
}

const okJson = (data) => ({
  ok: true,
  status: 200,
  text: async () => "",
  json: async () => data,
});
const okRes = () => okJson({});
const failRes = () => ({ ok: false, status: 400, text: async () => "bad" });
const goneRes = () => ({ ok: false, status: 404, text: async () => "gone" });

const env = {
  TURNSTILE_SECRET_KEY: "ts_test",
  RESEND_API_KEY: "re_test",
  RESEND_SEGMENT_ID: "seg_123",
  ARTIST_INBOX: "studio@example.com",
  ARTIST_SENDER: "Gallery <studio@example.com>",
  SITE_URL: "https://barbart.ca",
  ADMIN_API_TOKEN: "admin_test",
};

function postContext(body, envOverride = {}) {
  return {
    request: new Request("https://barbart.ca/api/collectors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ turnstileToken: "tok", ...body }),
    }),
    env: { ...env, ...envOverride },
  };
}

function emptyList() {
  return okJson({ object: "list", data: [] });
}

/** Resend stub with an empty list where writes succeed and deletes miss. */
function stubEmptyList() {
  stubFetch((url, init) => {
    if (url.includes("/segments/")) return emptyList();
    if (url.endsWith("/emails")) return okRes();
    if (url.includes("/contacts")) {
      return init?.method === "DELETE" ? goneRes() : okRes();
    }
    return failRes();
  });
}

function sentEmails() {
  return calls
    .filter((c) => c.url.endsWith("/emails"))
    .map((c) => JSON.parse(c.init.body));
}

function confirmLinkOf(email) {
  const mail = sentEmails().find((m) => m.to.includes(email));
  assert.ok(mail, `no email sent to ${email}`);
  const url = new URL(mail.text.match(/https:\/\/\S+/)[0]);
  return {
    email: url.searchParams.get("email"),
    token: url.searchParams.get("token"),
  };
}

describe("subscribe", () => {
  it("rejects bad addresses and missing configuration before contacting Resend", async () => {
    stubFetch(okRes);
    const bad = await onRequestPost(postContext({ email: "nope" }));
    assert.equal(bad.status, 400);
    const unconfigured = await onRequestPost(
      postContext({ email: "fan@example.com" }, { RESEND_API_KEY: "" }),
    );
    assert.equal(unconfigured.status, 500);
    assert.equal(calls.length, 0);
  });

  it("answers an address already on the list like a new one", async () => {
    stubFetch((url) => {
      if (url.includes("/segments/")) {
        return okJson({
          object: "list",
          data: [{ email: "fan@example.com", unsubscribed: false }],
        });
      }
      if (url.endsWith("/emails")) return okRes();
      return failRes();
    });
    const res = await onRequestPost(postContext({ email: "fan@example.com" }));
    // Same status and body as a new join: nothing tells a stranger the
    // address is subscribed.
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { ok: true, emailed: true });
    // Its inbox hears it's already on the list, with no confirm link.
    const sent = sentEmails();
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /already on the studio list/);
    assert.doesNotMatch(sent[0].text, /token=/);
  });
});

describe("confirm", () => {
  it("confirms the emailed link and joins the segment even with a non-ASCII domain", async () => {
    stubEmptyList();
    const address = "jan@łódź.pl";
    const sub = await onRequestPost(postContext({ email: address }));
    assert.equal(sub.status, 201);
    assert.deepEqual(await sub.json(), { ok: true, emailed: true });
    const { email, token } = confirmLinkOf(address);
    assert.equal(email, address);
    assert.ok(token);
    const res = await onRequestPost(
      postContext({ action: "confirm", email, token }),
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    // Never deleted first: a failed re-add would drop a subscriber.
    assert.ok(!calls.some((c) => c.init?.method === "DELETE"));
    const created = calls.find(
      (c) =>
        c.url === "https://api.resend.com/contacts" && c.init.method === "POST",
    );
    assert.ok(created, "confirmation should add the contact");
    const body = JSON.parse(created.init.body);
    assert.equal(body.email, address);
    assert.equal(body.unsubscribed, false);
    assert.deepEqual(body.segments, [{ id: env.RESEND_SEGMENT_ID }]);
  });

  it("says so when Resend won't add them, so they can retry", async () => {
    stubEmptyList();
    await onRequestPost(postContext({ email: "fan@example.com" }));
    const { email, token } = confirmLinkOf("fan@example.com");
    stubFetch(() => failRes());
    const res = await onRequestPost(
      postContext({ action: "confirm", email, token }),
    );
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /tap the link again/);
  });

  it("rejects tampered and expired links", async () => {
    stubEmptyList();
    const bad = await onRequestPost(
      postContext({ action: "confirm", email: "fan@example.com", token: "x" }),
    );
    assert.equal(bad.status, 400);
    const old = await issueLinkToken(
      env,
      "fan@example.com",
      "confirm",
      Date.now() - 8 * 24 * 60 * 60 * 1000,
    );
    const stale = await onRequestPost(
      postContext({ action: "confirm", email: "fan@example.com", token: old }),
    );
    assert.equal(stale.status, 400);
  });
});

function assertDeleted(email) {
  const url = `https://api.resend.com/contacts/${encodeURIComponent(email)}`;
  assert.equal(
    calls.filter((c) => c.url === url && c.init.method === "DELETE").length,
    1,
    email,
  );
}

describe("unsubscribe", () => {
  it("says so, and sends no goodbye, when the list refuses the removal", async () => {
    stubFetch((url, init) => {
      if (url.includes("/segments/"))
        return okJson({
          object: "list",
          data: [{ email: "fan@example.com", unsubscribed: false }],
        });
      if (url.includes("/contacts/") && init?.method === "DELETE")
        return { ok: false, status: 429, text: async () => "slow down" };
      if (url.endsWith("/emails")) return okRes();
      return failRes();
    });
    const res = await onRequestPost(
      postContext({ action: "unsubscribe", email: "fan@example.com" }),
    );
    assert.equal(res.status, 500);
    assert.equal(sentEmails().length, 0);
  });

  it("removes by link and says goodbye", async () => {
    stubEmptyList();
    const token = await issueLinkToken(env, "fan@example.com", "goodbye");
    const res = await onRequestPost(
      postContext({ action: "unsubscribe", email: "fan@example.com", token }),
    );
    assert.equal(res.status, 200);
    assertDeleted("fan@example.com");
    const goodbye = sentEmails().find((m) => m.to.includes("fan@example.com"));
    assert.ok(goodbye);
    assert.match(goodbye.subject, /Removed/);
  });

  it("accepts RFC 8058 one-click unsubscribe with action in the query string", async () => {
    stubEmptyList();
    const token = await issueLinkToken(env, "fan@example.com", "goodbye");
    const res = await onRequestPost({
      request: new Request(
        `https://barbart.ca/api/collectors?action=unsubscribe&email=${encodeURIComponent("fan@example.com")}&token=${encodeURIComponent(token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "List-Unsubscribe=One-Click",
        },
      ),
      env,
    });
    assert.equal(res.status, 200);
    assertDeleted("fan@example.com");
  });

  it("mails only actual members while giving the same unsubscribe response to everyone", async () => {
    const member = "fan@example.com";
    stubFetch((url) =>
      url.includes("/segments/")
        ? okJson({ data: [{ email: member, unsubscribed: false }] })
        : okRes(),
    );
    for (const email of [member, "stranger@example.com"]) {
      const res = await onRequestPost(
        postContext({ action: "unsubscribe", email }),
      );
      assert.equal(res.status, 200, email);
      assert.deepEqual(await res.json(), { ok: true });
    }
    assertDeleted(member);
    assert.deepEqual(
      sentEmails().map((m) => m.to),
      [[member]],
    );
  });

  it("rejects a forged link", async () => {
    stubEmptyList();
    const res = await onRequestPost(
      postContext({
        action: "unsubscribe",
        email: "fan@example.com",
        token: "forged",
      }),
    );
    assert.equal(res.status, 400);
  });
});

describe("dev mock list", () => {
  /** Empty local table with no subscribers. */
  function stubCollectorsDb() {
    return {
      prepare: () => ({
        bind: () => ({
          first: async () => null,
          run: async () => ({}),
        }),
      }),
    };
  }

  function mockPostContext(body, envOverride = {}) {
    return {
      request: new Request("http://127.0.0.1:4331/api/collectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      env: {
        COLLECTORS_MOCK: "true",
        RESEND_API_KEY: "re_test",
        ARTIST_INBOX: "studio@example.com",
        ARTIST_SENDER: "Gallery <studio@example.com>",
        SITE_URL: "https://barbart.ca",
        DB: stubCollectorsDb(),
        ...envOverride,
      },
    };
  }

  it("sends through Resend for a test address, with the same French link available locally", async () => {
    stubFetch(() => okRes());
    const res = await onRequestPost(
      mockPostContext(
        { email: "delivered+fr@resend.dev", locale: "fr" },
        {
          // The deploy's catalog says which languages have pages.
          ASSETS: {
            fetch: async () =>
              Response.json({ paintings: [], languages: ["fr"] }),
          },
        },
      ),
    );
    assert.equal(res.status, 201);
    const mail = sentEmails().find((m) =>
      m.to.includes("delivered+fr@resend.dev"),
    );
    assert.equal(mail.subject, "Confirmez vos alertes de l’atelier");
    assert.match(mail.text, /\/fr\/email\/confirmed\?/);
    const data = await res.json();
    assert.match(
      data.devConfirmUrl,
      /^http:\/\/127\.0\.0\.1:4331\/fr\/email\/confirmed\?/,
    );
    assert.ok(mail.text.includes(data.devConfirmUrl));
  });

  it("keeps ordinary addresses and tests without a key local", async () => {
    stubFetch(okRes);
    for (const context of [
      mockPostContext({ email: "fan@example.com", locale: "xx" }),
      mockPostContext(
        { email: "delivered+join@resend.dev" },
        { RESEND_API_KEY: "" },
      ),
    ]) {
      const res = await onRequestPost(context);
      assert.equal(res.status, 201);
      assert.equal(sentEmails().length, 0);
      const data = await res.json();
      assert.match(
        data.devConfirmUrl,
        /^http:\/\/127\.0\.0\.1:4331\/email\/confirmed\?/,
      );
    }
  });
});

/** The studio's own list page: invite, remove, and see everyone. */
function studioPost(body, token = "admin_test") {
  return {
    request: new Request("https://barbart.ca/api/collectors", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    }),
    env,
  };
}

describe("studio list", () => {
  it("invites by sending the confirm email, with no spam check", async () => {
    stubEmptyList();
    const res = await onRequestPost(
      studioPost({ action: "invite", email: "met@example.com" }),
    );
    assert.equal(res.status, 201);
    const mail = sentEmails().find((m) => m.to.includes("met@example.com"));
    assert.ok(mail, "confirm email sent");
    assert.match(mail.text, /\/email\/confirmed\?email=/);
    // Nobody is added until they tap the link.
    assert.ok(!calls.some((c) => c.url === "https://api.resend.com/contacts"));
  });

  it("tells her when they're already on the list", async () => {
    stubFetch((url) =>
      url.includes("/segments/")
        ? okJson({ data: [{ email: "met@example.com", unsubscribed: false }] })
        : okRes(),
    );
    const res = await onRequestPost(
      studioPost({ action: "invite", email: "met@example.com" }),
    );
    assert.deepEqual(await res.json(), {
      ok: true,
      emailed: false,
      already: true,
    });
    assert.equal(sentEmails().length, 0);
  });

  it("removes without a goodbye email", async () => {
    stubEmptyList();
    const res = await onRequestPost(
      studioPost({ action: "remove", email: "fan@example.com" }),
    );
    assert.equal(res.status, 200);
    assertDeleted("fan@example.com");
    assert.equal(sentEmails().length, 0);
  });

  it("needs her sign-in to read or change the list", async () => {
    stubEmptyList();
    const res = await onRequestGet({
      request: new Request("https://barbart.ca/api/collectors"),
      env,
    });
    assert.equal(res.status, 401);
    for (const action of ["invite", "remove"]) {
      const res = await onRequestPost(
        studioPost({ action, email: "x@example.com" }, "wrong"),
      );
      assert.equal(res.status, 401);
    }
    assert.equal(calls.length, 0);
  });

  it("counts only active subscribers but shows the status of every address", async () => {
    stubFetch(() =>
      okJson({
        data: [
          { email: "a@example.com", unsubscribed: false },
          { email: "b@example.com", unsubscribed: true },
        ],
      }),
    );
    const get = (query) =>
      onRequestGet({
        request: new Request("https://barbart.ca/api/collectors" + query, {
          headers: { authorization: "Bearer admin_test" },
        }),
        env,
      });
    const count = await get("");
    assert.deepEqual(await count.json(), { total: 1 });
    const res = await get("?list=1");
    const data = await res.json();
    assert.equal(data.total, 1);
    assert.deepEqual(
      data.contacts.map((c) => [c.email, c.unsubscribed]),
      [
        ["a@example.com", false],
        ["b@example.com", true],
      ],
    );
  });
});
