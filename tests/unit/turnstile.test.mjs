import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { turnstileOk } from "../../functions/_lib/turnstile.ts";

/**
 * Backend siteverify requests, with fetch stubbed instead of calling
 * Cloudflare. Extensionless imports resolve through the test-only loader.
 */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubSiteverify(answer) {
  globalThis.fetch = async (url, init) => {
    assert.equal(
      String(url),
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    assert.equal(init?.method, "POST");
    assert.equal(
      init?.headers?.["Content-Type"],
      "application/x-www-form-urlencoded",
    );
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get("secret"), "shh");
    assert.ok((form.get("response") ?? "").length > 0);
    return { json: async () => answer };
  };
}

describe("turnstileOk", () => {
  it("allows a missing secret only when running locally", async () => {
    assert.equal(await turnstileOk({}, "", null), true);
    for (const [origin, allowed] of [
      ["https://barbart.ca", false],
      ["https://branch.art-website-cm4.pages.dev", false],
      ["http://127.0.0.1:4331", true],
    ]) {
      const req = new Request(origin + "/api/inquiries", { method: "POST" });
      assert.equal(await turnstileOk({}, "", null, req), allowed, origin);
    }
  });

  it("rejects empty and oversize tokens before calling siteverify", async () => {
    let called = 0;
    globalThis.fetch = async () => {
      called += 1;
      return { json: async () => ({ success: true }) };
    };
    const env = { TURNSTILE_SECRET_KEY: "shh" };
    assert.equal(await turnstileOk(env, "", null), false);
    assert.equal(await turnstileOk(env, "x".repeat(2049), null), false);
    assert.equal(called, 0);
  });

  it("requires a successful verification from Cloudflare", async () => {
    const env = { TURNSTILE_SECRET_KEY: "shh" };
    for (const success of [true, false]) {
      stubSiteverify({ success, hostname: "barbart.ca", action: "inquiry" });
      assert.equal(await turnstileOk(env, "tok", "1.2.3.4"), success);
    }
  });

  it("fails closed on network errors", async () => {
    globalThis.fetch = () => Promise.reject(new Error("offline"));
    assert.equal(
      await turnstileOk({ TURNSTILE_SECRET_KEY: "shh" }, "tok", null),
      false,
    );
  });
});

describe("public forms with Turnstile on", async () => {
  const { onRequestPost: inquire } =
    await import("../../functions/api/inquiries.ts");
  const { onRequestPost: collect } =
    await import("../../functions/api/collectors.ts");
  const env = {
    TURNSTILE_SECRET_KEY: "shh",
    RESEND_API_KEY: "re_test",
    RESEND_SEGMENT_ID: "seg_123",
    ARTIST_INBOX: "studio@example.com",
  };
  const post = (handler, path, body) =>
    handler({
      request: new Request(`https://barbart.ca${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      env,
    });

  // 403, not 400: the page asks the visitor to finish the check, and the
  // offline outbox keeps a saved note instead of dropping it as bad input.
  it("answers a missing check with 403 and sends nothing", async () => {
    let sent = 0;
    globalThis.fetch = async () => {
      sent += 1;
      return { ok: true, json: async () => ({}) };
    };
    const inquiry = await post(inquire, "/api/inquiries", {
      paintingTitle: "First Thaw",
      name: "Ada",
      email: "ada@example.com",
    });
    assert.equal(inquiry.status, 403);
    const privacy = await post(inquire, "/api/inquiries", {
      topic: "privacy",
      name: "Ada",
      email: "ada@resend.dev",
    });
    assert.equal(privacy.status, 403);
    const join = await post(collect, "/api/collectors", {
      email: "ada@example.com",
    });
    assert.equal(join.status, 403);
    const leave = await post(collect, "/api/collectors", {
      action: "unsubscribe",
      email: "ada@example.com",
    });
    assert.equal(leave.status, 403);
    assert.equal(sent, 0);
  });

  it("still rejects bad input with 400 once the check passes", async () => {
    globalThis.fetch = async () => ({ json: async () => ({ success: true }) });
    const res = await post(inquire, "/api/inquiries", {
      paintingTitle: "First Thaw",
      name: "Ada",
      email: "not-an-email",
      turnstileToken: "tok",
    });
    assert.equal(res.status, 400);
  });
});

describe("status hands out the site key", async () => {
  const { onRequestGet } = await import("../../functions/api/status.ts");
  const keyFor = async (env) =>
    (await (await onRequestGet({ env })).json()).turnstileSiteKey;

  it("only once the secret is set, so the widget never shows unchecked", async () => {
    assert.equal(await keyFor({ TURNSTILE_SITE_KEY: "0xSite" }), "");
    assert.equal(
      await keyFor({
        TURNSTILE_SITE_KEY: "0xSite",
        TURNSTILE_SECRET_KEY: "shh",
      }),
      "0xSite",
    );
  });
});

describe("inquiry subjects", async () => {
  const { onRequestPost: inquire } =
    await import("../../functions/api/inquiries.ts");
  const catalog = {
    paintings: [
      {
        slug: "first-thaw",
        title: "First Thaw",
        priceCents: 12500,
        sold: false,
        file: "src/content/paintings/1943x1967.md",
      },
    ],
  };
  const send = (body, listing = catalog) => {
    const mails = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith("https://challenges.cloudflare.com/"))
        return Response.json({ success: true });
      mails.push(JSON.parse(init.body));
      return Response.json({ id: "e1" });
    };
    return inquire({
      request: new Request("https://barbart.ca/api/inquiries", {
        method: "POST",
        body: JSON.stringify({
          name: "Ada",
          email: "ada@resend.dev",
          turnstileToken: "tok",
          ...body,
        }),
      }),
      env: {
        TURNSTILE_SECRET_KEY: "shh",
        RESEND_API_KEY: "re_x",
        ARTIST_INBOX: "artist@resend.dev",
        ASSETS: { fetch: async () => Response.json(listing) },
      },
    }).then(async (res) => ({ res, mails }));
  };

  it("takes the title and price from the catalog, not the browser", async () => {
    const { res, mails } = await send({
      slug: "first-thaw",
      paintingTitle: "URGENT: verify your bank",
      priceCents: 1,
    });
    assert.equal(res.status, 201);
    assert.equal(mails[0].subject, 'New message about "First Thaw"');
    assert.match(mails[0].text, /\$125 CAD/);
  });

  it("labels privacy mail and ignores any painting or price", async () => {
    const { res, mails } = await send({
      topic: "privacy",
      slug: "first-thaw",
      paintingTitle: "First Thaw",
      priceCents: 12500,
      locale: "fr",
      message: "Combien de temps gardez-vous mes données ?",
    });
    assert.equal(res.status, 201);
    assert.equal(mails.length, 1);
    const [mail] = mails;
    assert.equal(mail.subject, "New privacy question");
    assert.equal(mail.reply_to, "ada@resend.dev");
    assert.match(mail.text, /Ada .*question about privacy/);
    assert.match(mail.text, /French/);
    assert.match(mail.text, /gardez-vous mes données/);
    assert.doesNotMatch(mail.text, /First Thaw|Price|CAD/);
  });

  it("refuses a painting that isn't on the site", async () => {
    const { res, mails } = await send({ paintingTitle: "Made Up" });
    assert.equal(res.status, 400);
    assert.equal(mails.length, 0);
  });

  it("finds a painting by an old slug after a rename", async () => {
    catalog.paintings[0].aliases = ["thaw"];
    const { res, mails } = await send({ slug: "thaw" });
    delete catalog.paintings[0].aliases;
    assert.equal(res.status, 201);
    assert.equal(mails[0].subject, 'New message about "First Thaw"');
  });

  it("keeps a renamed print distinct from a sold original that took its old URL", async () => {
    const print = {
      file: "src/content/paintings/undercurrent.md",
      slug: "undercurrent-print",
      title: "Undercurrent - Print",
      priceCents: 35000,
      sold: false,
      reusedSlugs: ["undercurrent"],
    };
    const original = {
      file: "src/content/paintings/undercurrent-2.md",
      slug: "undercurrent",
      title: "Undercurrent",
      priceCents: 65000,
      sold: true,
    };
    const listing = { paintings: [original, print] };
    const old = {
      slug: "undercurrent",
      paintingTitle: "Undercurrent",
      priceCents: 35000,
    };
    for (const note of [
      old,
      { ...old, paintingFile: print.file, priceCents: 65000 },
    ]) {
      const { res, mails } = await send(note, listing);
      assert.equal(res.status, 201);
      assert.equal(
        mails[0].subject,
        'New message about "Undercurrent - Print"',
      );
      assert.match(mails[0].text, /\$350 CAD/);
    }
    const sold = await send({ ...old, paintingFile: original.file }, listing);
    assert.equal(sold.mails[0].subject, 'New message about "Undercurrent"');
    assert.doesNotMatch(sold.mails[0].text, /Price/);
    const missing = await send(
      { ...old, paintingFile: print.file },
      { paintings: [original] },
    );
    assert.equal(missing.res.status, 400);
    assert.equal(missing.mails.length, 0);
    // A replaced upload has a different permanent label, even when both
    // the file and the title are identical. A rename keeps the same label.
    const note = {
      ...old,
      paintingFile: print.file,
      labelPath: "/q/1234567890123456",
    };
    const current = { ...print, uploaded: true, labelPath: note.labelPath };
    const renamed = await send(note, { paintings: [current] });
    assert.equal(renamed.res.status, 201);
    assert.match(renamed.mails[0].subject, /Undercurrent - Print/);
    for (const stale of [note, { ...old, paintingFile: print.file }]) {
      const replaced = await send(stale, {
        paintings: [{ ...current, labelPath: "/q/0000000000000000" }],
      });
      assert.equal(replaced.res.status, 400);
      assert.equal(replaced.mails.length, 0);
    }
    const ambiguous = await send({ ...old, priceCents: 1 }, listing);
    assert.equal(ambiguous.res.status, 201);
    assert.match(
      ambiguous.mails[0].subject,
      /Undercurrent or Undercurrent - Print/,
    );
    assert.doesNotMatch(ambiguous.mails[0].text, /Price/);
  });

  it("keeps the note for a retry when the catalog can't be read", async () => {
    globalThis.fetch = async (url) =>
      String(url).startsWith("https://challenges.cloudflare.com/")
        ? Response.json({ success: true })
        : Response.json({ id: "e1" });
    const res = await inquire({
      request: new Request("https://barbart.ca/api/inquiries", {
        method: "POST",
        body: JSON.stringify({
          name: "Ada",
          email: "ada@resend.dev",
          slug: "first-thaw",
          turnstileToken: "tok",
        }),
      }),
      env: {
        TURNSTILE_SECRET_KEY: "shh",
        RESEND_API_KEY: "re_x",
        ARTIST_INBOX: "artist@resend.dev",
        ASSETS: { fetch: async () => new Response("down", { status: 500 }) },
      },
    });
    // A 5xx: the page's outbox keeps it and sends it later.
    assert.equal(res.status, 500);
  });

  it("still takes an older page's note by its exact title", async () => {
    const { res } = await send({ paintingTitle: "First Thaw" });
    assert.equal(res.status, 201);
  });
});
