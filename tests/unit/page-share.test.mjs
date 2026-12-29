import { it } from "node:test";
import assert from "node:assert/strict";
import { sharePaintingPage, shareText } from "../../src/lib/page-share.ts";
import { buildShareCaption } from "../../src/lib/share-caption.ts";

it("builds a studio caption from available details without dangling separators", () => {
  const bare = {
    title: "First Thaw",
    priceLabel: null,
    sold: false,
    meta: "",
    labelPath: "/q/178ab337a2010fed",
  };
  const link = "https://barbart.ca/q/178ab337a2010fed";
  const title = "New in the gallery: “First Thaw”";
  assert.equal(
    buildShareCaption({
      ...bare,
      priceLabel: "$140 CAD",
      meta: "Oil on canvas",
    }),
    `${title} — Oil on canvas — $140 CAD\n${link}`,
  );
  assert.equal(
    buildShareCaption({
      ...bare,
      sold: true,
      priceLabel: "$140 CAD",
      meta: "Oil on canvas",
    }),
    `Sold — “First Thaw” — Oil on canvas\n${link}`,
  );
  assert.equal(buildShareCaption(bare), `${title}\n${link}`);
  assert.equal(
    buildShareCaption({ ...bare, title: "", labelPath: "" }),
    "New in the gallery: “Untitled”",
  );
});

it("shares a buyer price only when available and falls back for a blank title", () => {
  assert.equal(shareText("First Thaw", 12500), "“First Thaw” — $125 CAD");
  assert.equal(shareText("First Thaw", 0), "“First Thaw”");
  assert.equal(shareText("", 0), "this painting");
});

it("reports failure when the Web Share API is unavailable", async () => {
  assert.equal(
    await sharePaintingPage({
      title: "First Thaw",
      priceCents: 12500,
      url: "https://barbart.ca/paintings/first-thaw",
    }),
    "failed",
  );
});
