import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { main } from "../../scripts/compare-helpers.mjs";

/** The helper comparison with both APIs stubbed and the keychain and the
 * renderer swapped out: no real call, no real key. Her paintings are the
 * fixtures, never the live collection. */

const DIR = fileURLToPath(
  new URL("../fixtures/site/content/paintings", import.meta.url),
);
const FAKE = {
  deepseek: "sk-test-fake-deepseek",
  gemini: "AQ.test-fake-gemini",
};
const realFetch = globalThis.fetch;
const realLog = console.log;
afterEach(() => {
  globalThis.fetch = realFetch;
  console.log = realLog;
});

const ideas = (who) => ({
  titles: [`${who} One`, `${who} Two`, `${who} Three`],
  description: `${who} sees blue curves & <pale> shapes.`,
  alt: `${who} alt text.`,
});

/** Stubs both APIs; records what each was sent. */
function stubApis({ geminiStatus = 200 } = {}) {
  const sent = { deepseek: [], gemini: [] };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init.body));
    if (String(url).startsWith("https://api.deepseek.com/")) {
      sent.deepseek.push(body);
      return Response.json({
        choices: [{ message: { content: JSON.stringify(ideas("DS")) } }],
      });
    }
    if (new URL(url).hostname === "generativelanguage.googleapis.com") {
      sent.gemini.push(body);
      if (geminiStatus !== 200)
        return Response.json(
          { error: { code: geminiStatus, status: "RESOURCE_EXHAUSTED" } },
          { status: geminiStatus },
        );
      return Response.json({
        candidates: [
          { content: { parts: [{ text: JSON.stringify(ideas("GH")) }] } },
        ],
      });
    }
    throw new Error(`unexpected call to ${url}`);
  };
  return sent;
}

async function runMocked(opts) {
  const sent = stubApis(opts);
  const lines = [];
  console.log = (...a) => lines.push(a.join(" "));
  let rendered;
  const result = await main(["--out", "/tmp/never-written.jpg"], {
    dir: DIR,
    key: async (account) => FAKE[account],
    render: async (html, out) => {
      rendered = { html, out };
    },
  });
  return { ...result, sent, lines, rendered };
}

describe("compare-helpers", () => {
  it("asks both models the helper's real prompt for each painting and puts both on one sheet", async () => {
    const { rows, sent, rendered, lines } = await runMocked();
    const picks = rows.map(({ painting }) => painting);
    assert.equal(picks.length, 3);
    assert.equal(new Set(picks.map((p) => p.stem)).size, 3);
    assert.ok(picks.every((p) => !p.trash && !p.draft));
    assert.equal(sent.deepseek.length, 3);
    assert.equal(sent.gemini.length, 3);

    // The two helpers should get the same input with no hints from this painting.
    for (const [i, row] of rows.entries()) {
      const [systemMessage, input] = sent.deepseek[i].messages;
      const system = systemMessage.content;
      const gemini = sent.gemini[i];
      assert.equal(gemini.systemInstruction.parts[0].text, system);
      const [prompt, photo] = gemini.contents[0].parts;
      assert.equal(prompt.text, input.content[0].text);
      assert.doesNotMatch(prompt.text, /Working title/);
      assert.equal(
        `data:image/jpeg;base64,${photo.inlineData.data}`,
        input.content[1].image_url.url,
      );
      assert.ok(
        !system.includes(`“${row.painting.title}”:`),
        `${row.painting.title}'s own description isn't an example`,
      );
    }

    // One sheet, both models labelled, her title for reference, escaped.
    const html = rendered.html;
    assert.match(html, /<li>DS One<\/li>/);
    assert.match(html, /<li>GH Three<\/li>/);
    assert.match(html, /GH sees blue curves &amp; &lt;pale&gt; shapes\./);
    // The keys stay out of everything shown.
    for (const k of Object.values(FAKE)) {
      assert.ok(!html.includes(k));
      assert.ok(!lines.join("\n").includes(k));
    }
  });

  it("shows Google's free limit on the sheet instead of stopping, and asks no other model", async () => {
    const { rows, sent, rendered } = await runMocked({ geminiStatus: 429 });
    assert.equal(sent.gemini.length, 3);
    assert.equal(sent.deepseek.length, 3);
    assert.match(rows[0].answers.gemini.error, /429/);
    assert.match(rendered.html, /free limit/);
    assert.match(rendered.html, /<li>DS One<\/li>/);
  });
});
