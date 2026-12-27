import { expect, test, type Locator } from "@playwright/test";

async function checkResponsivePhoto(picture: Locator) {
  const source = picture.locator('source[type="image/avif"]');
  const image = picture.locator("img");
  const avif = await source.getAttribute("srcset");
  const webp = await image.getAttribute("srcset");
  const widths = (srcset: string | null) => srcset?.match(/\d+w/g) ?? [];
  expect(widths(avif).length).toBeGreaterThan(1);
  expect(widths(webp)).toEqual(widths(avif));
  expect(webp?.split(",").every((part) => /\.webp\s+\d+w/.test(part))).toBe(
    true,
  );
  await expect(image).toHaveAttribute("sizes", /\S/);
  await expect(source).toHaveAttribute(
    "sizes",
    (await image.getAttribute("sizes")) ?? "",
  );
}

test("gallery and detail pages offer responsive photos and prioritize the main painting", async ({
  page,
}) => {
  await page.goto("/");
  const hero = page.locator(".hero .feature img");
  await checkResponsivePhoto(page.locator(".hero .feature picture"));
  await expect(hero).toHaveAttribute("loading", "eager");
  await expect(hero).toHaveAttribute("fetchpriority", "high");
  const cards = page.locator("#gallery-static .card picture");
  await expect(cards.first()).toBeVisible();
  for (const picture of await cards.all()) {
    await checkResponsivePhoto(picture);
    await expect(picture.locator("img")).toHaveAttribute("loading", "lazy");
  }
  await page.goto("/paintings/night-reeds");
  const painting = page.locator("#photo-wrap picture");
  await checkResponsivePhoto(painting);
  await expect(painting.locator("img")).toHaveAttribute(
    "fetchpriority",
    "high",
  );
  const selected = await painting.locator("img").evaluate(async (img) => {
    if (!(img instanceof HTMLImageElement))
      throw new Error("Missing painting photo");
    await img.decode();
    return img.currentSrc;
  });
  expect(selected).toMatch(/\.avif$/);
});

test("manifest icons exist at installable sizes", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBeTruthy();
  const manifest = (await res.json()) as {
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
  };
  const bySize: Record<string, string | undefined> = {};
  for (const icon of manifest.icons) bySize[icon.sizes] = icon.purpose;
  expect("192x192" in bySize).toBe(true);
  expect("512x512" in bySize).toBe(true);
  expect(Object.values(bySize)).toContain("maskable");
  for (const icon of manifest.icons) {
    const file = await request.get(icon.src);
    expect(file.ok()).toBeTruthy();
    expect((await file.body()).length).toBeGreaterThan(1000);
  }
});
