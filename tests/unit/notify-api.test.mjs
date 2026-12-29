import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "../../functions/api/notify.ts";
import { onRequestGet as paintingImage } from "../../functions/api/painting-image.ts";

/** The studio's email to her list: the standard publish alert, or the
 * Email page's own subject and body. */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = { ADMIN_API_TOKEN: "admin" };
const newsletter = {
  email: { subject: "Open studio", body: "Saturday" },
  sendId: crypto.randomUUID(),
  confirmedCount: 2,
};
const call = (body) =>
  onRequestPost({
    request: new Request("https://barbart.ca/api/notify", {
      method: "POST",
      headers: { authorization: "Bearer admin" },
      body: JSON.stringify(body),
    }),
    env,
  });

describe("POST /api/notify", () => {
  it("sends nothing when email is unconfigured or switched off", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return Response.error();
    };
    const res = await call(newsletter);
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /isn't set up/);
    const off = await call({ email: false });
    assert.deepEqual(await off.json(), { emailed: false, emailTotal: 0 });
    assert.equal(calls, 0);
  });

  it("needs the studio's sign-in", async () => {
    const res = await onRequestPost({
      request: new Request("https://barbart.ca/api/notify", {
        method: "POST",
        body: "{}",
      }),
      env,
    });
    assert.equal(res.status, 401);
  });
});

describe("POST /api/notify with a mailing list", () => {
  const md = [
    "---",
    'title: "Prairie Moon"',
    "price: 140.00",
    'announcementId: "release"',
    'alt: "A pale moon over white cliffs"',
    "widthIn: 24",
    "heightIn: 36",
    'medium: "Acrylic on canvas"',
    "---",
    "A pale moon hangs over stacked bands of white cliff.",
    "",
  ].join("\n");
  const release = { email: true, announcementId: "release" };
  const entry = {
    slug: "prairie-moon",
    labelPath: "/q/1234567890abcdef",
    title: "Prairie Moon",
    priceCents: 14000,
    sold: false,
    file: "src/content/paintings/prairie-moon.md",
    image: "/_astro/prairie-moon.abc.jpg",
    announcementId: "release",
    description: "A pale moon hangs over stacked bands of white cliff.",
  };
  const mailEnv = (catalog = [entry], pageStatus = 200) => {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync("migrations/0009_gallery.sql", "utf8"));
    db.exec(readFileSync("migrations/0010_painting_announcements.sql", "utf8"));
    db.exec(readFileSync("migrations/0011_newsletter_sends.sql", "utf8"));
    return {
      DB: {
        prepare: (sql) => ({
          bind: (...args) => ({
            first: async () => db.prepare(sql).get(...args) ?? null,
            run: async () => db.prepare(sql).run(...args),
          }),
        }),
      },
      ...env,
      ALERTS_TOKEN: "nightly",
      GITHUB_REPO: "o/r",
      GITHUB_TOKEN: "gh",
      RESEND_API_KEY: "re_test",
      RESEND_SEGMENT_ID: "seg_123",
      ARTIST_INBOX: "studio@example.com",
      ASSETS: {
        fetch: async (req) =>
          req.url.endsWith("/catalog.json")
            ? Response.json({ paintings: catalog })
            : new Response("", { status: pageStatus }),
      },
    };
  };
  /** Stubs GitHub (the .md) and Resend (a two-person list, the send). */
  const stub = (content = md, lost = false) => {
    const sent = [];
    const read = [];
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.startsWith("https://api.github.com/")) {
        read.push(u);
        return new Response(content, { status: content === null ? 404 : 200 });
      }
      if (u.includes("/segments/"))
        return Response.json({
          data: [
            { id: "1", email: "a@resend.dev" },
            { id: "2", email: "b@resend.dev" },
          ],
        });
      sent.push(JSON.parse(init.body));
      if (lost) throw new Error("Response lost");
      return Response.json({ id: "b_1" });
    };
    return { sent, read };
  };
  const post = (e, body, auth = "Bearer admin") =>
    onRequestPost({
      request: new Request("https://barbart.ca/api/notify", {
        method: "POST",
        headers: { authorization: auth },
        body: JSON.stringify(body),
      }),
      env: e,
    });

  it("never broadcasts from a local preview, even if the mock count matches the real list", async () => {
    const { sent, read } = stub();
    const e = { ...mailEnv(), COLLECTORS_MOCK: "true" };
    for (const body of [newsletter, release]) {
      const res = await onRequestPost({
        request: new Request("http://127.0.0.1:4331/api/notify", {
          method: "POST",
          headers: { authorization: "Bearer admin" },
          body: JSON.stringify(body),
        }),
        env: e,
      });
      assert.equal(res.status, 501);
      assert.match((await res.json()).error, /No email was sent/);
    }
    assert.deepEqual({ sent, read }, { sent: [], read: [] });
  });

  it("waits for this exact release and a working page, without sending generic mail", async () => {
    const { sent } = stub();
    for (const e of [
      mailEnv([]),
      mailEnv([{ ...entry, announcementId: "older" }]),
      mailEnv([{ ...entry, labelPath: undefined }]),
      mailEnv([entry], 404),
      mailEnv([{ ...entry, priceCents: 20000 }]),
    ]) {
      assert.equal((await post(e, release)).status, 404);
    }
    assert.equal(
      (await post(mailEnv(), { email: true, file: entry.file })).status,
      404,
    );
    assert.equal(sent.length, 0);
  });

  it("requires a confirmed audience and returns one receipt across concurrent newsletter retries", async () => {
    const { sent } = stub();
    const e = mailEnv();
    for (const count of [undefined, 0, 1]) {
      const res = await post(e, { ...newsletter, confirmedCount: count });
      assert.equal(res.status, count === 1 ? 409 : 400);
    }
    assert.equal((await post(e, { ...newsletter, sendId: "" })).status, 400);
    assert.equal(sent.length, 0);
    const send = () => post(e, newsletter);
    const results = await Promise.all([send(), send()]);
    assert.ok(results.some((r) => r.ok));
    assert.deepEqual(await (await send()).json(), {
      emailed: true,
      emailTotal: 2,
      repeat: true,
      failed: false,
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "Open studio");
    // An intentionally new mailing can use the same words.
    assert.equal(
      (
        await post(e, {
          ...newsletter,
          sendId: crypto.randomUUID(),
          confirmedCount: null,
        })
      ).status,
      200,
    );
    assert.equal(sent.length, 2);
  });

  it("rejects a deleted, trashed, withdrawn or replaced release even with a live page", async () => {
    for (const content of [
      null,
      md.replace("price:", "trash: true\nprice:"),
      md.replace("price:", "draft: true\nprice:"),
      md.replace("release", "other"),
    ]) {
      const { sent } = stub(content);
      assert.equal((await post(mailEnv(), release)).status, 409);
      assert.equal(sent.length, 0);
    }
  });

  it("claims a release once across overlapping sends and retries", async () => {
    const { sent, read } = stub();
    const e = mailEnv();
    const send = () => post(e, release, "Bearer nightly");
    const responses = await Promise.all([send(), send()]);
    assert.ok(responses.every((r) => [200, 409].includes(r.status)));
    const results = await Promise.all(responses.map((r) => r.json()));
    assert.equal(results.find((r) => r.emailed)?.emailTotal, 2);
    assert.equal((await (await send()).json()).repeat, true);
    assert.match(read[0], /prairie-moon\.md/);
    assert.equal(sent.length, 1);
    assert.equal("scheduled_at" in sent[0], false);
    assert.equal(sent[0].subject, "New painting: Prairie Moon");
    assert.match(sent[0].html, /\$140 CAD/);
    assert.match(sent[0].text, /barbart\.ca\/q\/1234567890abcdef/);
    assert.ok(
      sent[0].html.includes('href="https://barbart.ca/q/1234567890abcdef"'),
    );
    const image = sent[0].html.match(/<img src="([^"]+)"/)[1];
    const renamed = { ...entry, slug: "night-sky", reusedSlugs: [entry.slug] };
    const replacement = {
      ...entry,
      labelPath: "/q/abcdef1234567890",
      image: "/other.jpg",
    };
    const photo = (url, paintings) =>
      paintingImage({
        request: new Request(url),
        env: {
          ASSETS: {
            fetch: async (req) =>
              req.url.endsWith("/catalog.json")
                ? Response.json({ paintings })
                : new Response(new URL(req.url).pathname),
          },
        },
      });
    assert.equal(
      await (await photo(image, [replacement, renamed])).text(),
      entry.image,
    );
    assert.equal((await photo(image, [replacement])).status, 404);
    const legacy = "https://barbart.ca/api/painting-image?slug=prairie-moon";
    assert.equal((await photo(legacy, [replacement, renamed])).status, 404);
    assert.equal(await (await photo(legacy, [entry])).text(), entry.image);
  });

  it("releases a painting claim only after a definite failure and delivers once on retry", async () => {
    const { sent } = stub();
    const healthy = globalThis.fetch;
    const e = mailEnv();
    globalThis.fetch = (url, init) =>
      String(url).includes("/segments/")
        ? Promise.resolve(new Response("outage", { status: 503 }))
        : healthy(url, init);
    const failed = await (await post(e, release)).json();
    assert.equal(failed.retryable, true);
    assert.equal(sent.length, 0);
    globalThis.fetch = healthy;
    assert.equal((await (await post(e, release)).json()).emailed, true);
    assert.equal((await (await post(e, release)).json()).repeat, true);
    assert.equal(sent.length, 1);
  });

  it("holds an ambiguous provider failure for review instead of sending twice", async () => {
    const { sent } = stub(md, true);
    const e = mailEnv();
    assert.equal((await (await post(e, release)).json()).failed, true);
    assert.equal((await post(e, release)).status, 409);
    assert.equal(sent.length, 1);
    assert.equal((await post(e, newsletter)).status, 409);
    assert.equal((await post(e, newsletter)).status, 409);
    assert.equal(sent.length, 2);
  });
});

describe("GET /api/notify", () => {
  it("previews the email from the draft words", async () => {
    const res = await onRequestGet({
      request: new Request(
        "https://barbart.ca/api/notify?subject=Open%20studio&body=Saturday",
        { headers: { authorization: "Bearer admin" } },
      ),
      env,
    });
    const data = await res.json();
    assert.equal(data.emailSubject, "Open studio");
    assert.match(data.emailText, /Saturday/);
    assert.equal("total" in data, false);
  });
});
