import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveDims, stemOf } from "../../src/lib/ar.ts";
import {
  appendSlugHistory,
  buildMarkdown,
  formatSlugHistory,
  isPublishDue,
  needsArRebuild,
  normalizePublishOn,
  paintingFilePaths,
  parsePainting,
  parseSlugHistory,
  patchPainting,
  publishDue,
  setOrder,
  setTrash,
} from "../../src/lib/painting-edit.ts";

describe("resolveDims", () => {
  it("uses the tape measurements when present", () => {
    assert.deepEqual(resolveDims(1943, 1967, 20, 20, 1.5), {
      w: 20,
      h: 20,
      d: 1.5,
    });
  });

  it("falls back to 24 in wide at the photo's aspect", () => {
    // 2000×1000 photo, no measurements → 24 wide, 12 tall, 1.5 deep.
    assert.deepEqual(resolveDims(2000, 1000, null, null, null), {
      w: 24,
      h: 12,
      d: 1.5,
    });
  });

  it("keeps a measured width and derives height from aspect", () => {
    assert.deepEqual(resolveDims(1000, 2000, 10, null, null), {
      w: 10,
      h: 20,
      d: 1.5,
    });
  });

  it("derives width from a measured height and the photo's shape", () => {
    // 1600 × 2000 photo, 36 in tall → 28.8 in wide.
    assert.deepEqual(resolveDims(1600, 2000, null, 36, null), {
      w: 28.8,
      h: 36,
      d: 1.5,
    });
  });

  it("never divides by zero on a degenerate photo", () => {
    const dims = resolveDims(0, 0, null, null, null);
    assert.equal(Number.isFinite(dims.h), true);
  });
});

describe("stemOf", () => {
  it("strips the paintings folder and extension", () => {
    assert.equal(stemOf("src/content/paintings/1943x1967.md"), "1943x1967");
    assert.equal(stemOf("src/content/paintings/IMG_5667.md"), "IMG_5667");
  });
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

describe("parsePainting photo/model refs", () => {
  it("reads image and model refs", () => {
    const p = parsePainting(SAMPLE);
    assert.equal(p?.image, "2122x2118.jpg");
    assert.equal(p?.modelGlb, "/models/2122x2118.glb");
    assert.equal(p?.modelUsdz, "/models/2122x2118.usdz");
  });

  it("defaults to empty when absent", () => {
    const p = parsePainting('---\ntitle: "X"\n---\nBody.\n');
    assert.equal(p?.image, "");
    assert.equal(p?.modelGlb, "");
  });
});

describe("patchPainting model refs", () => {
  const edits = {
    title: "Night Reeds",
    price: "140.00",
    alt: "Moody teal abstract",
    description: "Rain over dark water.",
    widthIn: "24",
    heightIn: "24",
    depthIn: "24",
    medium: "",
    draft: false,
    sold: false,
  };

  it("leaves existing model refs untouched without overrides", () => {
    const next = patchPainting(SAMPLE, edits);
    assert.match(next, /modelGlb: "\/models\/2122x2118\.glb"/);
    assert.match(next, /modelUsdz: "\/models\/2122x2118\.usdz"/);
    // Patched files keep the blank line after the frontmatter fence so
    // format:check passes.
    assert.match(next, /---\n\nRain over dark water\.\n$/);
  });

  it("writes fresh refs after a rebuild", () => {
    const next = patchPainting(SAMPLE, {
      ...edits,
      modelGlb: "/models/night-reeds.glb",
      modelUsdz: "/models/night-reeds.usdz",
    });
    assert.match(next, /modelGlb: "\/models\/night-reeds\.glb"/);
  });

  it("adds missing model keys after a rebuild", () => {
    const bare = SAMPLE.replace(/modelGlb:.*\nmodelUsdz:.*\n/, "");
    const next = patchPainting(bare, {
      ...edits,
      modelGlb: "/models/x.glb",
      modelUsdz: "/models/x.usdz",
    });
    assert.match(next, /modelGlb: "\/models\/x\.glb"/);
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

  it("updates dimensions like before", () => {
    const next = patchPainting(SAMPLE, { ...edits, widthIn: "30" });
    assert.match(next, /^widthIn: 30$/m);
  });

  it("writes the medium key when set", () => {
    const next = patchPainting(SAMPLE, { ...edits, medium: "Oil on canvas" });
    assert.match(next, /^medium: "Oil on canvas"$/m);
  });

  it("removes the medium key when emptied", () => {
    const withMedium = patchPainting(SAMPLE, { ...edits, medium: "Oil" });
    assert.match(withMedium, /^medium: "Oil"$/m);
    const next = patchPainting(withMedium, edits);
    assert.doesNotMatch(next, /^medium:/m);
  });

  it("flips the draft flag both ways", () => {
    assert.match(
      patchPainting(SAMPLE, { ...edits, draft: true }),
      /^draft: true$/m,
    );
    const back = patchPainting(SAMPLE, { ...edits, draft: true });
    assert.match(patchPainting(back, edits), /^draft: false$/m);
  });

  it("reads medium and draft back", () => {
    const p = parsePainting(
      patchPainting(SAMPLE, { ...edits, medium: "Oil", draft: true }),
    );
    assert.equal(p.medium, "Oil");
    assert.equal(p.draft, true);
    const plain = parsePainting(SAMPLE);
    assert.equal(plain.medium, "");
    assert.equal(plain.draft, false);
  });
});

describe("buildMarkdown", () => {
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

  it("keeps extra photos with a draft, including edits, trash and permanent removal", () => {
    const detailPhotos = [
      "detail-" + crypto.randomUUID() + ".jpg",
      "detail-" + crypto.randomUUID() + ".jpg",
    ];
    const md = buildMarkdown({ ...input, detailPhotos });
    const before = parsePainting(md);
    assert.deepEqual(before.detailPhotos, detailPhotos);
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
    assert.throws(() =>
      parsePainting(md.replace(detailPhotos[0], "other.jpg")),
    );
  });

  it("writes a complete draft file", () => {
    const md = buildMarkdown(input);
    assert.match(md, /^title: "First Thaw"$/m);
    assert.match(md, /^draft: true$/m);
    assert.match(md, /^medium: "Oil on canvas"$/m);
    assert.match(md, /^price: 125\.00$/m);
    // A blank line after the fence matches prettier and the committed files.
    assert.match(md, /---\n\nLate snow\.\n$/);
    const round = parsePainting(md);
    assert.equal(round.title, "First Thaw");
    assert.equal(round.draft, true);
    assert.equal(round.medium, "Oil on canvas");
    assert.equal(round.description, "Late snow.");
  });

  it("omits medium when blank, publishes when not a draft, and keeps sold", () => {
    const md = buildMarkdown({
      ...input,
      medium: "  ",
      draft: false,
      sold: true,
    });
    assert.doesNotMatch(md, /^medium:/m);
    assert.match(md, /^draft: false$/m);
    assert.match(md, /^sold: true$/m);
  });
});

describe("needsArRebuild", () => {
  const base = parsePainting(
    '---\ntitle: "A"\nprice: 10.00\ndraft: false\nwidthIn: 24\nheightIn: 36\ndepthIn: 1.5\nmodelGlb: "/models/a.glb"\nmodelUsdz: "/models/a.usdz"\n---\n\nBody.\n',
  );
  it("skips rebuild when dimensions match and both models exist", () => {
    assert.equal(
      needsArRebuild(base, { widthIn: "24", heightIn: "36", depthIn: "1.5" }),
      false,
    );
    assert.equal(
      needsArRebuild(base, { widthIn: "", heightIn: "", depthIn: "" }),
      false,
    );
  });
  it("requests rebuild when dimensions change or a model ref is missing", () => {
    assert.equal(
      needsArRebuild(base, { widthIn: "20", heightIn: "36", depthIn: "1.5" }),
      true,
    );
    assert.equal(
      needsArRebuild(
        { ...base, modelUsdz: "" },
        { widthIn: "24", heightIn: "36", depthIn: "1.5" },
      ),
      true,
    );
  });
});

describe("paintingFilePaths", () => {
  const md = "src/content/paintings/first-thaw.md";
  const full = {
    image: "first-thaw.jpg",
    modelGlb: "/models/first-thaw.glb",
    modelUsdz: "/models/first-thaw.usdz",
    trash: false,
    trashedAt: "",
  };
  it("removes md + photo + both models", () => {
    assert.deepEqual(paintingFilePaths(md, full), [
      md,
      "src/content/paintings/first-thaw.jpg",
      "public/models/first-thaw.glb",
      "public/models/first-thaw.usdz",
    ]);
  });
  it("skips missing photo and model-less paintings", () => {
    assert.deepEqual(
      paintingFilePaths(md, {
        image: "",
        modelGlb: "",
        modelUsdz: "",
        trash: false,
        trashedAt: "",
      }),
      [md],
    );
  });
  it("ignores non-model refs", () => {
    assert.deepEqual(
      paintingFilePaths(md, {
        image: "x.jpg",
        modelGlb: "https://cdn.example/m.glb",
        modelUsdz: "",
        trash: true,
        trashedAt: "2026-09-01",
      }),
      [md, "src/content/paintings/x.jpg"],
    );
  });
});

describe("setOrder", () => {
  const md = '---\ntitle: "A"\nprice: 10.00\ndraft: false\n---\n\nBody.\n';

  it("adds the key after the title, parses back", () => {
    const next = setOrder(md, 2);
    assert.match(next, /^title: "A"\norder: 2$/m);
    assert.equal(parsePainting(next).order, 2);
  });

  it("replaces the existing number in place", () => {
    assert.match(setOrder(setOrder(md, 2), 0), /^order: 0$/m);
  });

  it("clearing removes the line with no blank left behind", () => {
    const next = setOrder(setOrder(md, 2), null);
    assert.doesNotMatch(next, /^order:/m);
    assert.doesNotMatch(next, /\n\n(?=price)/);
    assert.equal(parsePainting(next).order, null);
  });

  it("garbled numbers parse as unordered", () => {
    assert.equal(
      parsePainting(md.replace("price:", "order: lots\nprice:")).order,
      null,
    );
  });
});

describe("trash flags", () => {
  const md = '---\ntitle: "A"\nprice: 10.00\ndraft: false\n---\n\nBody.\n';

  it("parses absent flags as never trashed", () => {
    const p = parsePainting(md);
    assert.equal(p.trash, false);
    assert.equal(p.trashedAt, "");
  });

  it("reads the flag and stamp back", () => {
    const p = parsePainting(
      md.replace("draft:", 'trash: true\ntrashedAt: "2026-09-01"\ndraft:'),
    );
    assert.equal(p.trash, true);
    assert.equal(p.trashedAt, "2026-09-01");
  });
});

describe("setTrash", () => {
  const md = '---\ntitle: "A"\nprice: 10.00\ndraft: false\n---\n\nBody.\n';

  it("stamps the day and parses back", () => {
    const next = setTrash(md, true, "2026-09-08");
    assert.match(next, /^trash: true$/m);
    assert.match(next, /^trashedAt: "2026-09-08"$/m);
    const p = parsePainting(next);
    assert.equal(p.trash, true);
    assert.equal(p.trashedAt, "2026-09-08");
  });

  it("restamping replaces the date in place", () => {
    const next = setTrash(setTrash(md, true, "2026-09-01"), true, "2026-09-08");
    assert.match(next, /^trashedAt: "2026-09-08"$/m);
    assert.doesNotMatch(next, /2026-09-01/);
  });

  it("restoring drops both keys with no blank left behind", () => {
    const next = setTrash(setTrash(md, true, "2026-09-08"), false, null);
    assert.doesNotMatch(next, /^trash:/m);
    assert.doesNotMatch(next, /^trashedAt:/m);
    assert.doesNotMatch(next, /\n\n(?=price)/);
    const p = parsePainting(next);
    assert.equal(p.trash, false);
    assert.equal(p.trashedAt, "");
  });

  it("normal edits leave the flags untouched", () => {
    const trashed = setTrash(md, true, "2026-09-08");
    const next = patchPainting(trashed, {
      title: "A",
      price: "10.00",
      alt: "",
      description: "Body.",
      widthIn: "",
      heightIn: "",
      depthIn: "",
      medium: "",
      draft: false,
      sold: false,
    });
    assert.match(next, /^trash: true$/m);
    assert.match(next, /^trashedAt: "2026-09-08"$/m);
  });
});

describe("scheduled publishing", () => {
  const TODAY = "2026-09-09";

  it("keeps real dates, drops typos and impossible days", () => {
    assert.equal(normalizePublishOn("2026-09-10"), "2026-09-10");
    assert.equal(normalizePublishOn(""), "");
    assert.equal(normalizePublishOn("tomorrow"), "");
    assert.equal(normalizePublishOn("2026-13-01"), "");
    assert.equal(normalizePublishOn("2026-02-30"), "");
    assert.equal(normalizePublishOn("09/10/2026"), "");
  });

  it("is due on arrival day, not before; garbage never due", () => {
    assert.equal(isPublishDue("2026-09-09", TODAY), true);
    assert.equal(isPublishDue("2026-09-01", TODAY), true);
    assert.equal(isPublishDue("2026-09-10", TODAY), false);
    assert.equal(isPublishDue("", TODAY), false);
    assert.equal(isPublishDue("someday", TODAY), false);
  });

  it("dates a scheduled painting the day it goes live", () => {
    const md = `---\ntitle: "Slow Thaw"\ndateAdded: 2026-09-01\ndraft: true\npublishOn: "2026-09-15"\n---\n\nBody.\n`;
    assert.match(publishDue(md, "2026-09-15"), /^dateAdded: 2026-09-15$/m);
  });

  it("flips a due draft live and drops its date", () => {
    const md = `---\ntitle: "Slow Thaw"\ndraft: true\npublishOn: "2026-09-01"\nprice: 100.00\n---\n\nBody.\n`;
    const next = publishDue(md);
    assert.match(next, /^draft: false$/m);
    assert.doesNotMatch(next, /^publishOn:/m);
    assert.match(next, /^title: "Slow Thaw"$/m);
    assert.match(next, /Body\.\n$/);
  });

  it("round-trips through patch, parse, and build", () => {
    const dated = patchPainting(SAMPLE, {
      title: "Night Reeds",
      price: "140.00",
      alt: "",
      description: "Body.",
      widthIn: "",
      heightIn: "",
      depthIn: "",
      medium: "",
      draft: true,
      sold: false,
      publishOn: "2026-09-10",
    });
    // Quoted, because an unquoted date parses as a Date and fails the build.
    assert.match(dated, /^publishOn: "2026-09-10"$/m);
    assert.equal(parsePainting(dated).publishOn, "2026-09-10");
    const cleared = patchPainting(dated, {
      title: "Night Reeds",
      price: "140.00",
      alt: "",
      description: "Body.",
      widthIn: "",
      heightIn: "",
      depthIn: "",
      medium: "",
      draft: false,
      sold: false,
      publishOn: "",
    });
    assert.doesNotMatch(cleared, /^publishOn:/m);
    // Passing undefined leaves the key unchanged.
    const kept = patchPainting(dated, {
      title: "Night Reeds",
      price: "140.00",
      alt: "",
      description: "Body.",
      widthIn: "",
      heightIn: "",
      depthIn: "",
      medium: "",
      draft: true,
      sold: false,
    });
    assert.match(kept, /^publishOn: "2026-09-10"$/m);
    const built = buildMarkdown({
      title: "T",
      price: 10,
      alt: "A",
      description: "B.",
      imageFile: "t.jpg",
      widthIn: null,
      heightIn: null,
      depthIn: null,
      medium: "",
      draft: true,
      publishOn: "2026-09-10",
      modelGlb: "",
      modelUsdz: "",
    });
    assert.match(built, /^publishOn: "2026-09-10"$/m);
  });
});

describe("rename history", () => {
  it("parses quoted lists, drops garbage, dedupes", () => {
    assert.deepEqual(parseSlugHistory('"old-slug, older-slug"'), [
      "old-slug",
      "older-slug",
    ]);
    assert.deepEqual(parseSlugHistory(""), []);
    assert.deepEqual(parseSlugHistory("ok, !!!, ok, Has-Caps"), [
      "ok",
      "has-caps",
    ]);
  });

  it("caps at ten, newest first", () => {
    const many = Array.from({ length: 12 }, (_, i) => `s${i}`).join(", ");
    assert.equal(parseSlugHistory(many).length, 10);
    assert.equal(appendSlugHistory("b, c", "a"), "a, b, c");
    assert.equal(appendSlugHistory("a, b", "b"), "b, a");
  });

  it("round-trips through patch and parse", () => {
    const edits = {
      title: "Night Reeds",
      price: "140.00",
      alt: "",
      description: "Body.",
      widthIn: "",
      heightIn: "",
      depthIn: "",
      medium: "",
      draft: false,
      sold: false,
      slugHistory: "night-reads",
    };
    const next = patchPainting(SAMPLE, edits);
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
  const edits = {
    title: "Night Reeds",
    price: "140.00",
    alt: "Moody teal abstract",
    description: "Rain over dark water.",
    widthIn: "24",
    heightIn: "24",
    depthIn: "",
    medium: "",
    draft: false,
    sold: false,
  };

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
  const edits = {
    title: "Night Reeds",
    price: "140.00",
    alt: "Moody teal abstract",
    widthIn: "24",
    heightIn: "24",
    depthIn: "1",
    draft: false,
    sold: false,
  };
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
  it("adds a medium to the frontmatter, not to a description line", () => {
    const md = SAMPLE.replace(/^medium:.*\n/m, "").replace(
      /\n---\n[\s\S]*$/,
      "\n---\n\nmedium: wax\nthen the rest.\n",
    );
    const next = patchPainting(md, {
      ...edits,
      medium: "Acrylic",
      description: "medium: wax\nthen the rest.",
    });
    assert.equal(parsePainting(next)?.medium, "Acrylic");
    assert.match(next, /\n---\n\nmedium: wax\nthen the rest\.\n$/);
  });
  it("sets the gallery order in the frontmatter, not in the description", () => {
    const md = SAMPLE.replace(/\n---\n[\s\S]*$/, "\n---\n\norder: of things\n");
    const next = setOrder(md, 3);
    assert.match(next.split("\n---\n")[0] ?? "", /^order: 3$/m);
    assert.match(next, /\n---\n\norder: of things\n$/);
  });
});
