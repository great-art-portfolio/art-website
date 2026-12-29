import { expect, type BrowserContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { slugifyTitle } from "../src/lib/site";

// The original five paintings plus a sold work, a draft and an unmeasured
// work. The three extra records reuse photos and models only in this build.
const dir = fileURLToPath(
  new URL("./fixtures/site/content/paintings/", import.meta.url),
);
export const paintingFiles: Record<string, string> = Object.fromEntries(
  readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => [name, readFileSync(join(dir, name), "utf8")]),
);
const paintings = Object.values(paintingFiles).map((raw) => {
  const title = raw.match(/^title:\s*"([^"]+)"/m)?.[1] ?? "";
  const modelGlb = raw.match(/^modelGlb:\s*"([^"]+)"/m)?.[1] ?? "";
  return {
    slug: slugifyTitle(title),
    title,
    sold: /^sold:\s*true/m.test(raw),
    draft: /^draft:\s*true/m.test(raw),
    price: raw.match(/^price:\s*([\d.]+)/m)?.[1] ?? "0",
    modelGlb,
    modelSrc: modelGlb
      ? `${modelGlb}?v=${createHash("sha256")
          .update(readFileSync(join(dir, "../..", modelGlb)))
          .digest("hex")
          .slice(0, 12)}`
      : "",
    measured:
      /^widthIn:\s*[\d.]*[1-9]/m.test(raw) &&
      /^heightIn:\s*[\d.]*[1-9]/m.test(raw),
  };
});

export const published = paintings.filter((p) => !p.draft);
export const drafts = paintings.filter((p) => p.draft);

// Scrolling to a form can bring the preview into view. Keep WebGL off the
// critical path for form tests. Uploads still build the real model files.
export async function stubPreviewRenderer(target: Page | BrowserContext) {
  await target.route("**/js/*/model-viewer.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'customElements.define("model-viewer", class extends HTMLElement {});',
    }),
  );
}

export async function fillDraft(page: Page, title: string) {
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/new");
  await page.locator("#de-title").fill(title);
  await page.locator("#de-price").fill("50");
  await page
    .locator("#de-photo")
    .setInputFiles("tests/fixtures/site/content/paintings/1943x1967.jpg");
  await expect(page.locator("#de-photo-preview")).toBeVisible();
}
