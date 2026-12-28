import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_IMAGE_CHARS,
  parseSuggestInput,
  parseSuggestion,
  SUGGESTION_SCHEMA,
  suggestWords,
  systemPrompt,
  voiceFrom,
} from "../../functions/_lib/suggest.ts";
import { onRequestGet, onRequestPost } from "../../functions/api/suggest.ts";

/** The writing helper, with fetch stubbed instead of calling Gemini. */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const IMAGE = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const KEY = "AQ.test-fake";
/** Gemini's answer around some text. */
const answer = (text) =>
  Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
const ideas = {
  titles: ["Night Water", "Blue Hollow", "Quiet Buds"],
  description: "Deep blue curves hold pale shapes.",
  alt: "Abstract painting with dark blue curves.",
};

function post(body, url = "http://127.0.0.1:4331/api/suggest") {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("parseSuggestInput", () => {
  it("trims the title and ignores invalid measurements", () => {
    const input = parseSuggestInput({
      image: IMAGE,
      title: "  Thaw ",
      widthIn: -3,
      heightIn: "9",
    });
    assert.equal(input?.title, "Thaw");
    assert.equal(input?.widthIn, null);
    assert.equal(input?.heightIn, null);
  });
});

describe("parseSuggestion", () => {
  it("strips quotes, drops repeats, and keeps three titles", () => {
    const out = parseSuggestion(
      "```json\n" +
        JSON.stringify({
          titles: ['"Thaw"', "Thaw", "“Reeds”", "Bow", "Extra"],
          description: "Words.",
        }) +
        "\n```",
    );
    assert.deepEqual(out?.titles, ["Thaw", "Reeds", "Bow"]);
    assert.equal(out?.alt, "");
  });

  it("gives up on answers without a title or description", () => {
    assert.equal(parseSuggestion("Sorry, I can't help."), null);
    assert.equal(parseSuggestion('{"titles": [], "description": "x"}'), null);
    assert.equal(parseSuggestion('{"titles": ["x"]}'), null);
  });
});

describe("suggestWords", () => {
  it("throws on an answer with no ideas in it, never asking another model", async () => {
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return Response.json({ candidates: [] });
    };
    await assert.rejects(
      suggestWords(
        { GEMINI_API_KEY: KEY, DEEPSEEK_API_KEY: "sk-test-fake" },
        parseSuggestInput({ image: IMAGE }),
      ),
      /Gemini sent no usable ideas/,
    );
    assert.equal(urls.length, 1);
    assert.equal(
      new URL(urls[0]).hostname,
      "generativelanguage.googleapis.com",
    );
  });
});

describe("/api/suggest", () => {
  it("reports whether the helper is set up", async () => {
    const get = (env) =>
      onRequestGet({
        request: new Request("http://127.0.0.1:4331/api/suggest"),
        env,
      }).then((r) => r.json());
    assert.deepEqual(await get({}), { enabled: false });
    // DeepSeek's key alone (translations) doesn't turn the helper on.
    assert.deepEqual(await get({ DEEPSEEK_API_KEY: "sk-test-fake" }), {
      enabled: false,
    });
    assert.deepEqual(await get({ GEMINI_API_KEY: KEY }), { enabled: true });
    const res = await onRequestPost({
      request: post({ image: IMAGE }),
      env: {},
    });
    assert.equal(res.status, 501);
    assert.match((await res.json()).howToEnable, /GEMINI_API_KEY.*Google/);
  });

  it("stays closed to the public", async () => {
    const res = await onRequestPost({
      request: post({ image: IMAGE }, "https://barbart.ca/api/suggest"),
      env: { GEMINI_API_KEY: KEY },
    });
    assert.equal(res.status, 401);
  });

  it("refuses missing, remote, non-image and oversized photos before sending", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new Error("no call expected");
    };
    for (const image of [
      undefined,
      "https://x/y.jpg",
      "data:text/html;base64,PGI+",
      `data:image/jpeg;base64,${"A".repeat(MAX_IMAGE_CHARS)}`,
    ]) {
      const res = await onRequestPost({
        request: post({ image }),
        env: { GEMINI_API_KEY: KEY },
      });
      assert.equal(res.status, 400);
    }
    assert.equal(calls, 0);
  });

  it("distinguishes service outages, rate limits and invalid keys", async () => {
    const failed = async (status, body = { error: { code: status } }) => {
      globalThis.fetch = async () => Response.json(body, { status });
      const res = await onRequestPost({
        request: post({ image: IMAGE }),
        env: { GEMINI_API_KEY: KEY },
      });
      assert.equal(res.status, 502);
      return (await res.json()).error;
    };
    assert.match(await failed(503), /try again/);
    assert.equal(
      await failed(429),
      "Google's free limit is used up for now — try again later.",
    );
    assert.match(await failed(403), /can't sign in/);
    assert.match(
      await failed(400, {
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          details: [{ reason: "API_KEY_INVALID" }],
        },
      }),
      /can't sign in/,
    );
  });
});

describe("her voice", () => {
  const catalog = [
    { title: "Old One", description: "Older words.", added: "2026-01-01" },
    { title: "No Words", description: "", added: "2026-09-01" },
    ...Array.from({ length: 9 }, (_, i) => ({
      title: `New ${i}`,
      description: `Newer words ${i}.`,
      added: `2026-10-0${i + 1}`,
    })),
  ];

  it("learns from her newest eight descriptions and every title", () => {
    const voice = voiceFrom(catalog);
    assert.equal(voice.examples.length, 8);
    assert.equal(voice.examples[0].title, "New 8");
    assert.ok(!voice.examples.some((e) => e.title === "Old One"));
    assert.ok(!voice.examples.some((e) => e.title === "No Words"));
    const prompt = systemPrompt(voice);
    assert.match(prompt, /“New 8”: Newer words 8\./);
    assert.match(prompt, /Old One, No Words/);
    // With no gallery yet, one example of hers still sets the tone.
    assert.match(
      systemPrompt({ examples: [], taken: [] }),
      /“Prairie Moon”: A pale moon/,
    );
  });

  it("sends the gallery, photo and notes to the helper and returns its ideas", async () => {
    let sent;
    globalThis.fetch = async (_url, init) => {
      sent = JSON.parse(init.body);
      return answer(JSON.stringify(ideas));
    };
    const res = await onRequestPost({
      request: post({
        image: IMAGE,
        title: "",
        medium: "Acrylic",
        widthIn: 12,
        heightIn: 12,
        notes: "March light",
      }),
      env: {
        GEMINI_API_KEY: KEY,
        ASSETS: {
          fetch: async () =>
            Response.json({
              paintings: [
                {
                  slug: "shoreline",
                  title: "Shoreline",
                  priceCents: 15000,
                  sold: false,
                  file: "src/content/paintings/x.md",
                  description: "Pale blues curve like a shoreline.",
                  added: "2026-09-01",
                },
              ],
            }),
        },
      },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), ideas);
    const system = sent.systemInstruction.parts[0].text;
    assert.match(system, /“Shoreline”: Pale blues curve like a shoreline\./);
    const [text, image] = sent.contents[0].parts;
    assert.match(text.text, /Medium: Acrylic/);
    assert.match(text.text, /Size: 12 × 12 in/);
    assert.match(text.text, /Her notes: March light/);
    assert.doesNotMatch(text.text, /Working title/);
    assert.deepEqual(image, {
      inlineData: { mimeType: "image/jpeg", data: "/9j/4AAQSkZJRg==" },
    });
    assert.deepEqual(
      sent.generationConfig.responseFormat.text.schema,
      SUGGESTION_SCHEMA,
    );
  });
});
