import { expect, test } from "@playwright/test";
import { drafts } from "./painting-fixtures";

/** The sitemap and robots.txt expose published paintings, not drafts or the studio. */

test("robots and sitemap point to the live gallery and exclude the studio", async ({
  request,
}) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  const xml = await res.text();
  expect(xml).toContain("https://barbart.ca/paintings/first-thaw");
  expect(xml).toContain("https://barbart.ca/");
  expect(xml).not.toContain("localhost");
  expect(xml).not.toContain("/admin");
  for (const { slug } of drafts)
    expect(xml).not.toContain(`/paintings/${slug}`);
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const txt = await robots.text();
  expect(txt).toContain("Sitemap: https://barbart.ca/sitemap.xml");
  expect(txt).toContain("Disallow: /admin\n");
  expect(txt).toContain("Disallow: /admin/");
});

test("studio pages ask crawlers not to index them and home shares featured alt", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
  await page.goto("/");
  const homeAlt = await page
    .locator('meta[property="og:image:alt"]')
    .getAttribute("content");
  expect((homeAlt ?? "").trim().length).toBeGreaterThan(0);
});

test("painting metadata and structured data share its photo and name the artist", async ({
  page,
}) => {
  await page.goto("/paintings/first-thaw");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://barbart.ca/paintings/first-thaw",
  );
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    "content",
    "https://barbart.ca/paintings/first-thaw",
  );
  const image = await page
    .locator('meta[property="og:image"]')
    .getAttribute("content");
  // Just the painting's name; her name rides along as the site name.
  await expect(page).toHaveTitle("First Thaw");
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
    "content",
    "Barbara Straka",
  );
  const raw = await page
    .locator('script[type="application/ld+json"]')
    .first()
    .textContent();
  expect(JSON.parse(raw ?? "{}")).toMatchObject({
    "@type": ["Product", "VisualArtwork"],
    name: "First Thaw",
    creator: { "@type": "Person" },
    brand: { name: "Barbara Straka" },
    url: "https://barbart.ca/paintings/first-thaw",
    offers: { url: "https://barbart.ca/paintings/first-thaw" },
    image,
  });
  expect(image).toMatch(/^https:\/\/barbart\.ca\/_astro\/.+\.jpe?g$/);
});
