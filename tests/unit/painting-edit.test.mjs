import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveDims, stemOf } from "../../src/lib/ar.ts";
import {
  appendSlugHistory,
  paintingAddresses,
  buildMarkdown,
  formatSlugHistory,
  isPublishDue,
  modelUpdate,
  normalizePublishOn,
  paintingFilePaths,
  parsePainting,
  parseSlugHistory,
  patchPainting,
  publishDue,
  retiredModels,
  setOrder,
  setTrash,
} from "../../src/lib/painting-edit.ts";

it("honors tape measurements and estimates only missing sides from the photo", () => {
  const dims = (w, h, d = null) => resolveDims(2000, 1000, w, h, d);
  assert.deepEqual(dims(20, 20, 1), { w: 20, h: 20, d: 1 });
  assert.deepEqual(dims(10, null), { w: 10, h: 5, d: 1.5 });
  assert.deepEqual(dims(null, 36), { w: 72, h: 36, d: 1.5 });
  assert.deepEqual(dims(null, null), { w: 24, h: 12, d: 1.5 });
  assert.ok(Number.isFinite(resolveDims(0, 0, null, null, null).h));
});

const SAMPLE = `---
title: "Night Reeds"
dateAdded: 2020-01-08
image: "2122x2118.jpg"
alt: "Moody teal abstract"
sold: false
price: 140.00
widthIn: 24
heightIn: 24
depthIn: 1.5
modelGlb: "/models/2122x2118.glb"
modelUsdz: "/models/2122x2118.usdz"
---
Rain over dark water.
`;

const edits = {
  title: "Night Reeds",
  price: "140.00",
  alt: "Moody teal abstract",
  description: "Rain over dark water.",
  widthIn: "24",
  heightIn: "24",
  depthIn: "1.5",
  medium: "",
  draft: false,
  sold: false,
};

const input = {
  title: "First Thaw",
  price: 125,
  alt: "Pale winter abstract",
  description: "Late snow.",
  imageFile: "first-thaw.jpg",
  widthIn: 24,
  heightIn: 36,
  depthIn: 1.5,
  medium: "Oil on canvas",
  draft: true,
  modelGlb: "",
  modelUsdz: "",
};

describe("editing painting files", () => {
  it("a rebuild adds or replaces both model references", () => {
    const bare = SAMPLE.replace(/^model.*\n/gm, "");
    for (const md of [bare, SAMPLE]) {
      const next = patchPainting(md, {
        ...edits,
        modelGlb: "/models/night-reeds.glb",
        modelUsdz: "/models/night-reeds.usdz",
      });
      assert.equal(parsePainting(next).modelGlb, "/models/night-reeds.glb");
      assert.equal(parsePainting(next).modelUsdz, "/models/night-reeds.usdz");
      assert.doesNotMatch(next, /\/models\/2122x2118/);
    }
  });

  it("drops stale model keys when cleared on a failed photo rebuild", () => {
    const next = patchPainting(SAMPLE, {
      ...edits,
      modelGlb: "",
      modelUsdz: "",
    });
    assert.doesNotMatch(next, /^modelGlb:/m);
    assert.doesNotMatch(next, /^modelUsdz:/m);
  });

  it("saves draft details and removes a cleared medium when publishing", () => {
    const draft = patchPainting(SAMPLE, {
      ...edits,
      medium: "Oil",
      draft: true,
      widthIn: "30",
    });
    const saved = parsePainting(draft);
    assert.equal(saved.medium, "Oil");
    assert.equal(saved.draft, true);
    assert.equal(saved.widthIn, "30");
    const published = patchPainting(draft, edits);
    const p = parsePainting(published);
    assert.doesNotMatch(published, /^medium:/m);
    assert.equal(p.draft, false);
    assert.equal(p?.image, "2122x2118.jpg");
    assert.equal(p?.modelGlb, "/models/2122x2118.glb");
    assert.equal(p?.modelUsdz, "/models/2122x2118.usdz");
    assert.match(published, /---\n\nRain over dark water\.\n$/);
  });
});

it("keeps extra photos with a draft, including edits, trash and permanent removal", () => {
  const detailPhotos = [
    "detail-" + crypto.randomUUID() + ".jpg",
    "detail-" + crypto.randomUUID() + ".jpg",
  ];
  const md = buildMarkdown({ ...input, detailPhotos });
  const before = parsePainting(md);
  assert.deepEqual(before.detailPhotos, detailPhotos);
  assert.match(md, /^price: 125\.00$/m);
  assert.match(md, /---\n\nLate snow\.\n$/);
  assert.equal(before.title, "First Thaw");
  assert.equal(before.draft, true);
  assert.equal(before.medium, "Oil on canvas");
  assert.equal(before.description, "Late snow.");
  const renamed = patchPainting(md, {
    ...before,
    title: "Snow",
    detailPhotos: undefined,
  });
  const trashed = parsePainting(setTrash(renamed, true, "2026-12-22"));
  assert.deepEqual(trashed.detailPhotos, detailPhotos);
  assert.deepEqual(paintingFilePaths("x.md", trashed), [
    "x.md",
    "src/content/paintings/first-thaw.jpg",
    ...detailPhotos.map((f) => "src/content/paintings/" + f),
  ]);
  const removed = patchPainting(md, { ...before, detailPhotos: [] });
  assert.doesNotMatch(removed, /detailPhotos/);
  assert.throws(() => parsePainting(md.replace(detailPhotos[0], "other.jpg")));
});

describe("wall models", () => {
  const measured = parsePainting(SAMPLE);
  const blank = { widthIn: "", heightIn: "", depthIn: "" };

  it("reuses models for unchanged sizes and rebuilds for a missing file or a resize", () => {
    assert.equal(modelUpdate(measured, edits), "keep");
    assert.equal(modelUpdate(measured, { ...edits, widthIn: "30" }), "rebuild");
    assert.equal(modelUpdate(measured, { ...edits, depthIn: "" }), "rebuild");
    for (const fields of [blank, { widthIn: "" }, { heightIn: "" }]) {
      const next = { ...edits, ...fields };
      assert.equal(modelUpdate(measured, next), "clear");
      const saved = parsePainting(patchPainting(SAMPLE, next));
      for (const key of Object.keys(blank)) assert.equal(saved[key], next[key]);
      assert.equal(modelUpdate(saved, next), "keep");
      assert.equal(modelUpdate(saved, edits), "rebuild");
    }
    for (const key of ["modelGlb", "modelUsdz"])
      assert.equal(
        modelUpdate({ ...measured, [key]: "" }, edits),
        "rebuild",
        key,
      );
  });

  it("keeps the photo and sold status when measurements are added after publication", () => {
    const md = buildMarkdown({
      ...input,
      draft: false,
      sold: true,
      medium: "  ",
      widthIn: null,
      heightIn: null,
      depthIn: null,
      modelGlb: "/models/estimate.glb",
      modelUsdz: "/models/estimate.usdz",
    });
    const painting = parsePainting(md);
    assert.equal(painting.draft, false);
    assert.doesNotMatch(md, /^medium:/m);
    assert.equal(painting.widthIn, "");
    assert.equal(painting.heightIn, "");
    assert.equal(modelUpdate(painting, blank), "keep");
    assert.equal(modelUpdate(painting, edits), "rebuild");
    const resized = parsePainting(
      patchPainting(md, { ...painting, widthIn: "24", heightIn: "36" }),
    );
    assert.equal(resized.image, painting.image);
    assert.equal(resized.sold, true);
    assert.equal(resized.widthIn, "24");
    assert.equal(resized.heightIn, "36");
  });
});

describe("permanent removal", () => {
  const md = "src/content/paintings/2122x2118.md";
  it("removes the original photo and local models while ignoring external refs", () => {
    assert.equal(stemOf(md), "2122x2118");
    assert.deepEqual(paintingFilePaths(md, parsePainting(SAMPLE)), [
      md,
      "src/content/paintings/2122x2118.jpg",
      "public/models/2122x2118.glb",
      "public/models/2122x2118.usdz",
    ]);
    const bare = parsePainting('---\ntitle: "X"\n---\nBody.\n');
    assert.equal(bare.image, "");
    assert.equal(bare.modelGlb, "");
    assert.deepEqual(paintingFilePaths(md, bare), [md]);
    assert.deepEqual(
      paintingFilePaths(md, { ...bare, modelGlb: "https://cdn.example/m.glb" }),
      [md],
    );
    const before = parsePainting(SAMPLE);
    const cleared = patchPainting(SAMPLE, {
      ...before,
      modelGlb: "",
      modelUsdz: "",
    });
    assert.deepEqual(retiredModels(md, before, cleared), [
      "public/models/2122x2118.glb",
      "public/models/2122x2118.usdz",
    ]);
    assert.deepEqual(retiredModels(md, before, SAMPLE), []);
    assert.deepEqual(retiredModels("other.md", before, cleared), []);
  });
});

describe("setOrder", () => {
  const md = '---\ntitle: "A"\nprice: 10.00\ndraft: false\n---\n\nBody.\n';

  it("reorders a painting and restores its original file when cleared", () => {
    const placed = setOrder(md, 2);
    assert.equal(parsePainting(placed).order, 2);
    const moved = setOrder(placed, 0);
    assert.equal(parsePainting(moved).order, 0);
    assert.equal(setOrder(moved, null), md);
    assert.equal(
      parsePainting(md.replace("price:", "order: lots\nprice:")).order,
      null,
    );
  });
});

describe("trash", () => {
  it("keeps the latest deletion date through edits and clears it on restore", () => {
    const trashed = setTrash(SAMPLE, true, "2026-09-01");
    const next = setTrash(trashed, true, "2026-09-08");
    assert.doesNotMatch(next, /2026-09-01/);
    assert.match(next, /^trashedAt: "2026-09-08"$/m);
    const restored = setTrash(next, false, null);
    assert.equal(restored, SAMPLE);
    assert.equal(parsePainting(restored).trash, false);
    assert.equal(parsePainting(restored).trashedAt, "");
    const saved = parsePainting(
      patchPainting(next, { ...edits, title: "Rain" }),
    );
    assert.equal(saved.trash, true);
    assert.equal(saved.trashedAt, "2026-09-08");
  });
});

describe("scheduled publishing", () => {
  const TODAY = "2026-09-09";

  it("makes real dates due only on or after the scheduled day", () => {
    for (const invalid of [
      "",
      "tomorrow",
      "2026-13-01",
      "2026-02-30",
      "09/10/2026",
    ]) {
      assert.equal(normalizePublishOn(invalid), "", invalid);
      assert.equal(isPublishDue(invalid, TODAY), false, invalid);
    }
    assert.equal(isPublishDue("2026-09-09", TODAY), true);
    assert.equal(isPublishDue("2026-09-01", TODAY), true);
    assert.equal(isPublishDue("2026-09-10", TODAY), false);
  });

  it("puts the new painting in the gallery on its publication date", () => {
    const md = `---\ntitle: "Slow Thaw"\ndateAdded: 2026-09-01\ndraft: true\npublishOn: "2026-09-15"\n---\n\nBody.\n`;
    const next = publishDue(md, "2026-09-15");
    assert.match(next, /^dateAdded: 2026-09-15$/m);
    assert.match(next, /^draft: false$/m);
    assert.doesNotMatch(next, /^publishOn:/m);
    assert.match(next, /^title: "Slow Thaw"$/m);
    assert.match(next, /Body\.\n$/);
  });

  it("quotes scheduled dates, preserves them during edits and supports clearing", () => {
    const publishOn = "2026-09-10";
    const draft = { ...edits, draft: true };
    const dated = patchPainting(SAMPLE, { ...draft, publishOn });
    const built = buildMarkdown({ ...input, publishOn });
    // Unquoted YAML dates would parse as Date objects and fail the build.
    for (const md of [built, dated, patchPainting(dated, draft)]) {
      assert.match(md, /^publishOn: "2026-09-10"$/m);
      assert.equal(parsePainting(md).publishOn, publishOn);
    }
    assert.doesNotMatch(
      patchPainting(dated, { ...edits, publishOn: "" }),
      /^publishOn:/m,
    );
  });
});

describe("rename history", () => {
  it("keeps ten unique, valid redirects with the latest first", () => {
    assert.deepEqual(parseSlugHistory('"old-slug, older-slug"'), [
      "old-slug",
      "older-slug",
    ]);
    assert.deepEqual(parseSlugHistory(""), []);
    assert.deepEqual(parseSlugHistory("ok, !!!, ok, Has-Caps"), [
      "ok",
      "has-caps",
    ]);
    const many = Array.from({ length: 12 }, (_, i) => `s${i}`).join(", ");
    assert.equal(parseSlugHistory(many).length, 10);
    assert.equal(appendSlugHistory("b, c", "a"), "a, b, c");
    assert.equal(appendSlugHistory("a, b", "b"), "b, a");
    const links = paintingAddresses([
      { slug: "rain", slugHistory: "spring, river, rain, snow" },
      { slug: "snow", slugHistory: "river" },
    ]);
    assert.deepEqual(links[0].aliases, ["spring"]);
    assert.deepEqual(links[0].reusedSlugs, ["river", "snow"]);
    assert.deepEqual(links[1].aliases, []);
    assert.deepEqual(links[1].reusedSlugs, ["river"]);
  });

  it("round-trips through patch and parse", () => {
    const next = patchPainting(SAMPLE, {
      ...edits,
      slugHistory: "night-reads",
    });
    assert.match(next, /^slugHistory: "night-reads"$/m);
    assert.equal(parsePainting(next).slugHistory, "night-reads");
    // undefined leaves the key unchanged; "" removes it.
    assert.match(
      patchPainting(next, { ...edits, slugHistory: undefined }),
      /^slugHistory: "night-reads"$/m,
    );
    const cleared = patchPainting(next, { ...edits, slugHistory: "" });
    assert.doesNotMatch(cleared, /^slugHistory:/m);
    assert.equal(parsePainting(SAMPLE).slugHistory, "");
    assert.equal(formatSlugHistory([]), "");
  });
});

describe("patchPainting never writes a file the build rejects", () => {
  it("keeps $ sequences in her words literal", () => {
    const next = patchPainting(SAMPLE, {
      ...edits,
      title: "Worth $' and $& and $$",
    });
    const title = next.match(/^title: (.*)$/m)?.[1];
    assert.equal(JSON.parse(title), "Worth $' and $& and $$");
    assert.equal(next.match(/^---$/gm)?.length, 2);
  });

  it("skips a size that rounds to zero", () => {
    const next = patchPainting(SAMPLE, { ...edits, widthIn: "0.04" });
    assert.doesNotMatch(next, /^widthIn: 0$/m);
  });
});

describe("frontmatter edits stay in the frontmatter", () => {
  it("keeps a pasted line separator from breaking the next save", () => {
    const once = patchPainting(SAMPLE, {
      ...edits,
      title: "New Sep",
      medium: "",
      description: "Rain.",
    });
    const twice = patchPainting(once, {
      ...edits,
      title: "Second",
      medium: "",
      description: "Rain.",
    });
    assert.equal(parsePainting(once)?.title, "New Sep");
    assert.equal(parsePainting(twice)?.title, "Second");
    assert.equal(twice.match(/^title:/gm)?.length, 1);
  });

  it("keeps order and medium changes out of the description", () => {
    const description = "medium: wax\norder: of things";
    const md = SAMPLE.replace(/^medium:.*\n/m, "").replace(
      /\n---\n[\s\S]*$/,
      `\n---\n\n${description}\n`,
    );
    const next = setOrder(
      patchPainting(md, { ...edits, medium: "Acrylic", description }),
      3,
    );
    const saved = parsePainting(next);
    assert.equal(saved.medium, "Acrylic");
    assert.equal(saved.order, 3);
    assert.equal(saved.description, description);
  });
});
