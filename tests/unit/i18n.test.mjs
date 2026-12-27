import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanLocales, LOCALES, localePath } from "../../src/i18n/locales.ts";
import {
  formatTranslationFile,
  missingLocales,
  parseTranslationFile,
  sourceHash,
  translationPath,
} from "../../src/i18n/painting-text.ts";
import { t } from "../../src/i18n/strings.ts";
import {
  parseTranslateInput,
  parseTranslation,
  translateWords,
} from "../../functions/_lib/translate.ts";
import { formatDimensionsCm, sizeFor } from "../../src/lib/dims.ts";
import { buildMetrics } from "../../functions/_lib/metrics.ts";
import {
  GALLERY_PATH,
  isReadableFile,
} from "../../functions/_lib/gallery-paths.ts";

/** The translated site: paths per language, the words every language
 * must carry, and the painting translations the studio writes. */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("language paths", () => {
  it("puts other languages under their code and leaves English alone", () => {
    assert.equal(localePath("en", "/paintings/x"), "/paintings/x");
    assert.equal(localePath("fr", "/paintings/x"), "/fr/paintings/x");
    assert.equal(localePath("fr", "/"), "/fr");
    assert.equal(localePath("ja", "/#about"), "/ja#about");
  });

  it("keeps only offered languages, in order, without English", () => {
    assert.deepEqual(cleanLocales(["ja", "en", "fr", "zz", 3]), ["fr", "ja"]);
    assert.deepEqual(cleanLocales("fr"), []);
  });
});

describe("every language's words", () => {
  // Types cover keys and functions. Check the actual translations for blanks,
  // missing list items and lost emphasis.
  function checkWords(english, translated, path) {
    if (typeof english === "string") {
      assert.ok(translated.trim(), path);
      assert.equal(
        (translated.match(/<strong>/g) ?? []).length,
        (english.match(/<strong>/g) ?? []).length,
        path,
      );
    } else if (typeof english === "object") {
      if (Array.isArray(english))
        assert.equal(translated.length, english.length, path);
      for (const [key, value] of Object.entries(english))
        checkWords(value, translated[key], `${path}.${key}`);
    }
  }

  it("every offered language has complete text and keeps the buyer price", () => {
    for (const { code } of LOCALES) {
      const words = t(code);
      checkWords(t("en"), words, code);
      assert.match(words.painting.buyNow("$140 CAD"), /\$140 CAD/, code);
      assert.match(words.gallery.count(1), /1/, code);
      assert.match(words.gallery.count(3), /3/, code);
    }
  });

  it("counts Polish works with the right plural", () => {
    const pl = t("pl");
    assert.notEqual(pl.gallery.count(2), pl.gallery.count(5));
    assert.equal(
      pl.gallery.count(12).replace("12", ""),
      pl.gallery.count(5).replace("5", ""),
    );
  });
});

describe("painting translation files", () => {
  const english = {
    title: "Prairie Moon",
    description: "A pale moon.",
    alt: "A moon",
    medium: "",
  };
  const french = {
    title: "Lune des prairies",
    description: "Une lune pâle.",
    alt: "Une lune",
    medium: "",
  };

  it("sits beside the painting by file name", () => {
    assert.equal(
      translationPath("src/content/paintings/img_5667.md"),
      "src/content/translations/img_5667.json",
    );
  });

  it("round-trips and drops what it doesn't know", () => {
    const text = formatTranslationFile({
      source: sourceHash(english),
      langs: { fr: french },
    });
    const back = parseTranslationFile({ ...JSON.parse(text), zz: french });
    assert.deepEqual(back, {
      source: sourceHash(english),
      langs: { fr: french },
    });
    assert.deepEqual(parseTranslationFile(null), { source: "", langs: {} });
  });

  it("refuses a partial translation, and asks again for one saved earlier", () => {
    // Title only: no description, though the English has one.
    const out = parseTranslation(
      JSON.stringify({ fr: { title: "Lune des prairies" } }),
      ["fr"],
      english,
    );
    assert.deepEqual(out, {});
    const file = {
      source: sourceHash(english),
      langs: { fr: { ...french, description: "" } },
    };
    assert.deepEqual(missingLocales(file, english, ["fr"]), ["fr"]);
  });

  it("asks only for missing languages while the English is unchanged", () => {
    const file = { source: sourceHash(english), langs: { fr: french } };
    assert.deepEqual(missingLocales(file, english, ["fr", "ja"]), ["ja"]);
    // Changed English: everything again.
    assert.deepEqual(
      missingLocales(file, { ...english, title: "Night Moon" }, ["fr", "ja"]),
      ["fr", "ja"],
    );
  });

  it("changes the hash with any of her words", () => {
    const h = sourceHash(english);
    for (const key of ["title", "description", "alt", "medium"])
      assert.notEqual(sourceHash({ ...english, [key]: "changed" }), h, key);
  });
});

describe("translate", () => {
  it("needs a title and at least one language", () => {
    assert.equal(
      parseTranslateInput({ words: { title: "" }, locales: ["fr"] }),
      null,
    );
    assert.equal(
      parseTranslateInput({ words: { title: "X" }, locales: ["en"] }),
      null,
    );
    assert.deepEqual(
      parseTranslateInput({ words: { title: " X " }, locales: ["ja", "fr"] }),
      {
        kind: "painting",
        words: { title: "X", description: "", alt: "", medium: "" },
        locales: ["fr", "ja"],
      },
    );
  });

  it("reads the model's JSON, fenced or not, and keeps empty fields empty", () => {
    const out = parseTranslation(
      '```json\n{"fr": {"title": "Lune", "description": "Une lune.", "alt": "x", "medium": "Huile"}, "ja": {"title": ""}}\n```',
      ["fr", "ja"],
      { title: "Moon", description: "A moon.", alt: "a", medium: "" },
    );
    assert.deepEqual(out, {
      fr: { title: "Lune", description: "Une lune.", alt: "x", medium: "" },
    });
    assert.deepEqual(
      parseTranslation("no json", ["fr"], {
        title: "M",
        description: "",
        alt: "",
        medium: "",
      }),
      {},
    );
  });

  it("asks four languages at a time and keeps what came back", async () => {
    const asked = [];
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      const codes = [
        ...body.messages[1].content.matchAll(/\b([a-z]{2}) \(/g),
      ].map((m) => m[1]);
      asked.push(codes);
      if (codes.includes("ja")) return new Response("down", { status: 503 });
      const reply = Object.fromEntries(
        codes.map((c) => [c, { title: `T-${c}` }]),
      );
      return Response.json({
        choices: [{ message: { content: JSON.stringify(reply) } }],
      });
    };
    const out = await translateWords(
      { DEEPSEEK_API_KEY: "sk-test-fake" },
      {
        kind: "painting",
        words: { title: "Moon", description: "", alt: "", medium: "" },
        locales: ["fr", "es", "pt", "de", "it", "nl", "pl", "ja", "ko"],
      },
    );
    assert.equal(asked.length, 3);
    assert.ok(asked.every((g) => g.length <= 4));
    // The group with Japanese failed; the others still came back.
    assert.equal(out.fr.title, "T-fr");
    assert.equal(out.ja, undefined);
    assert.equal(out.it, undefined);
    assert.equal(out.ko.title, "T-ko");
  });

  it("throws when nothing came back", async () => {
    globalThis.fetch = async () => new Response("down", { status: 503 });
    await assert.rejects(
      translateWords(
        { DEEPSEEK_API_KEY: "sk-test-fake" },
        {
          kind: "banner",
          words: { title: "Open studio", description: "", alt: "", medium: "" },
          locales: ["fr"],
        },
      ),
    );
  });

  it("asks DeepSeek with thinking off, and says when its balance is used up", async () => {
    let sent;
    globalThis.fetch = async (_url, init) => {
      sent = JSON.parse(init.body);
      return new Response("{}", { status: 402 });
    };
    await assert.rejects(
      translateWords(
        { DEEPSEEK_API_KEY: "sk-test-fake" },
        {
          kind: "banner",
          words: { title: "Open studio", description: "", alt: "", medium: "" },
          locales: ["fr"],
        },
      ),
      /DeepSeek's balance is used up \(402\): top up at platform\.deepseek\.com/,
    );
    assert.equal(sent.model, "deepseek-flash");
    assert.deepEqual(sent.thinking, { type: "disabled" });
    assert.equal(sent.tools, undefined);
    assert.equal(sent.reasoning_effort, undefined);
  });
});

describe("sizes abroad", () => {
  it("gives centimetres, with inches after on the painting page", () => {
    assert.equal(formatDimensionsCm(36, 36, 1.5), "91 × 91 × 3.8 cm");
    assert.equal(sizeFor("en", 24, 36, null), "24 × 36 in");
    assert.equal(sizeFor("fr", 24, 36, null), "61 × 91 cm");
    assert.equal(sizeFor("fr", 24, 36, null, true), "61 × 91 cm (24 × 36 in)");
    assert.equal(sizeFor("fr", null, 36, null), "");
  });
});

describe("metrics across languages", () => {
  it("counts every language's copy as the same painting", () => {
    const m = buildMetrics(
      {
        days: [],
        before: [],
        pages: [
          { count: 5, dimensions: { requestPath: "/paintings/night-reeds" } },
          {
            count: 2,
            dimensions: { requestPath: "/fr/paintings/night-reeds" },
          },
        ],
        sources: [],
        places: [],
        devices: [],
      },
      { from: new Date("2026-10-01"), to: new Date("2026-10-02") },
      "barbart.ca",
    );
    assert.deepEqual(m.paintings, [{ slug: "night-reeds", views: 7 }]);
  });
});

describe("studio file rules", () => {
  it("lets the studio read and write translations and the language list", () => {
    assert.ok(isReadableFile("src/content/translations/img_5667.json"));
    assert.ok(isReadableFile("src/content/languages.json"));
    assert.ok(!isReadableFile("src/content/translations/../x.json"));
    assert.ok(GALLERY_PATH.test("src/content/translations/img_5667.json"));
    assert.ok(GALLERY_PATH.test("src/content/languages.json"));
    assert.ok(!GALLERY_PATH.test("src/content/other.json"));
  });
});

describe("POST /api/translate", () => {
  it("stays on this machine for local requests", async () => {
    const { onRequestPost } = await import("../../functions/api/translate.ts");
    globalThis.fetch = async () => {
      throw new Error("no call expected");
    };
    const res = await onRequestPost({
      request: new Request("http://localhost:4331/api/translate", {
        method: "POST",
        body: JSON.stringify({ words: { title: "X" }, locales: ["fr"] }),
      }),
      env: { DEEPSEEK_API_KEY: "sk-test-fake" },
    });
    assert.equal(res.status, 501);
  });
});

describe("banner translations", () => {
  it("keep her whole note, past 200 characters", () => {
    const long = "Ouvert samedi. ".repeat(20).trim();
    const file = parseTranslationFile({ source: "x", fr: { title: long } });
    assert.equal(file.langs.fr.title, long);
  });
});
