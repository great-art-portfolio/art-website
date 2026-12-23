import { expect, test } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHOW_PRICES, slugifyTitle } from "../src/lib/site";

/**
 * Gallery checks generated from the paintings collection, so a new painting is
 * covered automatically. Only read-only paths are exercised.
 */

interface Painting {
  slug: string;
  title: string;
  sold: boolean;
  draft: boolean;
  price: string;
  modelGlb: string;
  measured: boolean;
}

function loadPaintings(): Painting[] {
  const dir = join(
    dirname(fileURLToPath(import.meta.url)),
    "fixtures",
    "site",
    "content",
    "paintings",
  );
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const raw = readFileSync(join(dir, f), "utf8");
      const title = raw.match(/^title:\s*"([^"]+)"/m)?.[1] ?? "";
      return {
        slug: slugifyTitle(title),
        title,
        sold: /^sold:\s*true/m.test(raw),
        draft: /^draft:\s*true/m.test(raw),
        price: raw.match(/^price:\s*([\d.]+)/m)?.[1] ?? "0",
        modelGlb: raw.match(/^modelGlb:\s*"([^"]+)"/m)?.[1] ?? "",
        measured:
          /^widthIn:\s*[\d.]*[1-9]/m.test(raw) &&
          /^heightIn:\s*[\d.]*[1-9]/m.test(raw),
      };
    });
}

const paintings = loadPaintings();
// Drafts only exist in the studio, with no gallery card, buyer page, or static
// path. The buyer-facing assertions below cover published paintings only.
const published = paintings.filter((p) => !p.draft);
const drafts = paintings.filter((p) => p.draft);
const available = published.filter((p) => !p.sold);
const sold = published.filter((p) => p.sold);

test("gallery shows one card per available painting, each linked correctly", async ({
  page,
}) => {
  expect(available.length).toBeGreaterThan(0);
  await page.goto("/");
  // The newest painting hangs beside the headline; the rest are in the grid.
  const cards = page.locator("#main a.card");
  await expect(cards).toHaveCount(available.length);
  await expect(page.locator(".hero .feature .card")).toHaveCount(1);
  for (const p of available) {
    const card = page.locator(`#main a.card[href="/paintings/${p.slug}"]`);
    await expect(card).toHaveCount(1);
    await expect(card.locator(".caption-title")).toHaveText(p.title);
    const alt = await card.locator("img").getAttribute("alt");
    expect(alt?.trim() !== "").toBe(true);
  }
});

test("gallery photos never paint letterbox bars", async ({ page }) => {
  await page.goto("/");
  // At high zoom, tall photos are capped with max-height and object-fit:
  // contain. The photo element has no background so the bars blend into the
  // mat.
  const img = page.locator("#gallery-static .card .mat img").first();
  await expect(img).toBeVisible();
  await expect(img).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(img).toHaveCSS("object-fit", "contain");
});

test("the mat hugs every photo shape at zoom", async ({ page }) => {
  // A short viewport simulates high zoom. With the height capped, the box
  // should still match the photo's aspect ratio for squares and portraits.
  await page.setViewportSize({ width: 1400, height: 500 });
  await page.goto("/");
  const imgs = page.locator("#gallery-static .card .mat img");
  const count = await imgs.count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < Math.min(count, 4); i++) {
    const img = imgs.nth(i);
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        img.evaluate(
          (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
        ),
      )
      .toBe(true);
    const ratio = await img.evaluate((el: HTMLImageElement) => {
      const box = el.getBoundingClientRect();
      if (box.height === 0 || el.naturalHeight === 0) return null;
      return {
        box: box.width / box.height,
        natural: el.naturalWidth / el.naturalHeight,
      };
    });
    expect(ratio).not.toBeNull();
    if (ratio !== null) {
      expect(Math.abs(ratio.box - ratio.natural)).toBeLessThan(0.05);
    }
  }
});

test("inquiry fields preview their ring on hover", async ({ page }) => {
  expect(available.length).toBeGreaterThan(0);
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  // Scripts hide the form behind "Interested?". Revealing it focuses the name
  // box, so move focus away first since this test is about hover.
  await page.locator("#inquiry-reveal").click();
  await page.locator("#inquiry-form h2").click();
  const name = page.locator('#inquiry-form input[name="name"]');
  await expect(name).toBeVisible();
  // Hover again inside each poll. A late-loading image can shift the input
  // under or away from the pointer during the fade, as in the clay hover test.
  await expect(async () => {
    await page.mouse.move(5, 5);
    expect(await name.evaluate((el) => getComputedStyle(el).outlineColor)).toBe(
      "rgba(0, 0, 0, 0)",
    );
  }).toPass();
  await expect(async () => {
    await name.hover();
    expect(await name.evaluate((el) => getComputedStyle(el).outlineColor)).toBe(
      "rgba(164, 74, 36, 0.55)",
    );
  }).toPass();
  // The ring fades in rather than appearing instantly. This checks the
  // transition, not just the end state.
  const preview = await name.evaluate((el) => getComputedStyle(el).transition);
  expect(preview).toContain("outline-color");
  expect(preview).toContain("0.2s");
  // The border stays unchanged, so only the ring shows.
  await expect(name).toHaveCSS("border-color", "rgb(229, 220, 203)");
});

test("interested is the page's one solid button on light theme", async ({
  page,
}) => {
  expect(available.length).toBeGreaterThan(0);
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  // It's the only way to buy, so it reads as the clear next step: solid
  // clay with white text. Headless runs in light mode by default.
  const reveal = page.locator("#inquiry-reveal");
  // Clay as either an rgb or a P3 computed color.
  await expect(reveal).toHaveCSS(
    "background-color",
    /164, 74, 36|0\.622 0\.289 0\.133/,
  );
  await expect(reveal).toHaveCSS("color", "rgb(255, 255, 255)");
});

test("hovering a card prefetches its painting page", async ({ page }) => {
  expect(available.length).toBeGreaterThan(0);
  await page.goto("/");
  const href = `/paintings/${available[0]?.slug ?? ""}`;
  const card = page.locator(`#gallery-static .card[href="${href}"]`);
  await expect(card).toHaveAttribute("data-astro-prefetch", "hover");
  // Hover prefetches the page without navigating, so the tap loads instantly.
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith(href), { timeout: 10_000 }),
    card.hover(),
  ]);
  expect(req.url().endsWith(href)).toBe(true);
  expect(page.url().endsWith("/")).toBe(true);
});

test("reduced motion keeps gallery cards planted", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const card = page.locator("#gallery-static .card").first();
  await card.hover();
  await expect(card.locator(".mat")).toHaveCSS("transform", "none");
});

test("sold archive matches the collection (absent while nothing is sold)", async ({
  page,
}) => {
  await page.goto("/");
  if (sold.length === 0) {
    await expect(page.locator("#sold")).toHaveCount(0);
    return;
  }
  await expect(page.locator("#sold .card")).toHaveCount(sold.length);
  for (const p of sold) {
    await expect(
      page.locator(`#sold .card[href="/paintings/${p.slug}"] .badge.sold`),
    ).toHaveCount(1);
  }
});

test("clicking a card opens its painting page", async ({ page }) => {
  await page.goto("/");
  await page
    .locator(
      `#gallery-static .card[href="/paintings/${available[0]?.slug ?? ""}"]`,
    )
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/paintings/${available[0]?.slug ?? ""}/?$`),
  );
  await expect(page.locator(".info h1")).toHaveText(available[0]?.title ?? "");
});

for (const p of published) {
  test(`painting page for "${p.title}" carries its contract`, async ({
    page,
  }) => {
    await page.goto(`/paintings/${p.slug}`);
    await expect(page.locator(".info h1")).toHaveText(p.title);
    // Link back to the collection.
    await expect(page.locator('.crumbs a[href="/"]')).toHaveCount(1);
    // Structured data for search/sharing.
    const jsonLd = await page
      .locator('script[type="application/ld+json"]')
      .textContent();
    // A product that's also an artwork, by the artist, pictured by the
    // 1200px share copy rather than the print-quality original.
    const data = JSON.parse(jsonLd ?? "{}");
    expect(data["@type"]).toEqual(["Product", "VisualArtwork"]);
    expect(data.name).toBe(p.title);
    expect(data.creator?.["@type"]).toBe("Person");
    expect(String(data.image)).toMatch(/\.jpe?g$/);
    // The artist's address must not appear in public markup.
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);

    if (p.sold) {
      await expect(page.locator(".sold-note")).toBeVisible();
      await expect(page.locator("#inquiry-form")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Interested?" }),
      ).toHaveCount(0);
    } else {
      if (SHOW_PRICES) {
        await expect(page.locator(".price")).toHaveText(
          `$${Number(p.price)} CAD`,
        );
      }
      // The inquiry form requires name and email and has a honeypot field.
      await expect(
        page.locator('#inquiry-form input[name="name"]'),
      ).toHaveAttribute("required", "");
      await expect(
        page.locator('#inquiry-form input[name="email"]'),
      ).toHaveAttribute("required", "");
      await expect(
        page.locator('#inquiry-form input[name="website"]'),
      ).toHaveCount(1);
      // The AR section appears only when the frontmatter lists models and
      // her width and height (unmeasured, the model is only a guess).
      if (p.modelGlb === "" || !p.measured) {
        await expect(page.locator("#ar-mount")).toHaveCount(0);
        const glb = await page.locator("main.detail").getAttribute("data-glb");
        expect(glb ?? "").toBe("");
      } else {
        await expect(page.locator("#ar-mount")).toBeVisible();
        await expect(page.locator("main.detail")).toHaveAttribute(
          "data-glb",
          p.modelGlb,
        );
      }
    }
  });
}

test("page share stays parked behind its flag", async ({ page }) => {
  // SHOW_PAGE_SHARE is off until the button placement is decided, so no
  // share button renders. Restore the share specs from git history when the
  // flag is turned on.
  await page.goto("/paintings/first-thaw");
  await expect(page.locator("#pg-share")).toHaveCount(0);
  // The back link is the only control in its row.
  await expect(page.locator('.crumbs a[href="/"]')).toBeVisible();
});

test("the wall preview follows the inquiry form and waits for a visitor on desktop", async ({
  page,
}) => {
  const target = available.find((p) => p.modelGlb !== "" && p.measured);
  if (!target) throw new Error("Missing measured painting with a model");
  // Keep the whole stage above the fold. Only pointer input should be
  // needed here. The separate small-screen test covers the scroll gate.
  await page.setViewportSize({ width: 1280, height: 1600 });
  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith("model-viewer.js") || path.endsWith(".glb"))
      requests.push(path);
  });
  const response = await page.goto(`/paintings/${target.slug}`);
  expect(await response?.text()).toContain("ar-skeleton");
  // The inquiry form comes before AR, so it opens with the painting visible.
  const order = await page.evaluate(() => {
    const info = document.querySelector(".info");
    const form = document.getElementById("inquiry-form");
    const ar = document.getElementById("ar-mount");
    if (info === null || form === null || ar === null) return [] as string[];
    return Array.from(info.children).map((el) => el.id || el.tagName);
  });
  expect(order).toContain("inquiry-form");
  expect(order).toContain("ar-mount");
  expect(order.indexOf("inquiry-form")).toBeLessThan(order.indexOf("ar-mount"));

  await expect(page.locator("#ar-mount")).toHaveAttribute(
    "data-wired-src",
    target.modelGlb,
  );
  await expect(page.locator("#ar-mount")).toBeInViewport();
  // The intersection callback starts a dynamic import. Let startup requests
  // settle so an eager import can't race the negative assertion.
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([]);
  await expect(page.locator("#ar-stage .ar-skeleton")).toBeInViewport();
  const viewer = page.locator("#ar-stage model-viewer");
  await expect(viewer).toHaveCount(0);

  await page.mouse.move(200, 200);
  await expect(viewer).toHaveAttribute("src", target.modelGlb, {
    timeout: 15_000,
  });
  await expect(viewer).toHaveAttribute("loading", "lazy");
  await expect(viewer).toHaveAttribute("touch-action", "pan-y");
  await expect(viewer).toHaveAttribute("poster", /.+/);
});

test("viewing one painting after another shows each painting's own 3D model", async ({
  page,
}) => {
  // View Transitions keep the page script alive across navigations, so the
  // viewer has to update to the current painting.
  const withModels = available.filter((p) => p.modelGlb !== "");
  expect(withModels.length).toBeGreaterThan(1);
  const [first, second] = withModels as [Painting, Painting];
  await page.goto(`/paintings/${first.slug}`);
  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  await expect(page.locator("#ar-stage model-viewer")).toHaveAttribute(
    "src",
    first.modelGlb,
    { timeout: 15_000 },
  );
  await page.locator('.crumbs a[href="/"]').click();
  await expect(page).toHaveURL(/\/$/);
  await page.locator(`#main a.card[href="/paintings/${second.slug}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/paintings/${second.slug}/?$`));
  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  await expect(page.locator("#ar-stage model-viewer")).toHaveAttribute(
    "src",
    second.modelGlb,
    { timeout: 15_000 },
  );
});

test("3D model waits for the visitor to scroll to it", async ({ browser }) => {
  // On a small phone viewport the AR section starts below the fold.
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
  });
  const page = await context.newPage();
  const withModels = available.filter((p) => p.modelGlb !== "");
  expect(withModels.length).toBeGreaterThan(0);
  let glbRequests = 0;
  let viewerLibRequests = 0;
  await page.route("**/*.glb", async (route) => {
    glbRequests += 1;
    await route.continue();
  });
  // The file loads as /js/model-viewer.js?v=<hash>.
  await page.route("**/*model-viewer*.js*", async (route) => {
    viewerLibRequests += 1;
    await route.continue();
  });
  await page.goto(`/paintings/${withModels[0]?.slug ?? ""}`);
  await expect(page.locator("#ar-mount")).toBeVisible();
  // Confirm the section starts out of view. Otherwise the zero-request
  // assertions below would pass trivially.
  const mountTop = await page
    .locator("#ar-mount")
    .evaluate((el) => el.getBoundingClientRect().top);
  expect(mountTop).toBeGreaterThan(640);
  await page.waitForTimeout(2000);
  expect(glbRequests).toBe(0);
  expect(viewerLibRequests).toBe(0);
  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  await expect.poll(() => glbRequests, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect
    .poll(() => viewerLibRequests, { timeout: 15_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              document.querySelector("#ar-stage model-viewer") as {
                loaded?: boolean;
              } | null
            )?.loaded === true,
        ),
      { timeout: 15_000 },
    )
    .toBe(true);
  await context.close();
});

test("install option stays hidden until the browser offers it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#install-app")).toBeHidden();
  await page.evaluate(() => {
    const e = new Event("beforeinstallprompt");
    (e as unknown as { prompt: () => void }).prompt = () => undefined;
    window.dispatchEvent(e);
  });
  const install = page.locator("#install-app");
  await expect(install).toBeVisible();
  await install.click();
  await expect(install).toBeHidden();
});

test("photo lightbox opens on tap and closes on Escape", async ({ page }) => {
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  await expect(page.locator("#lightbox")).toBeHidden();
  await page.locator("#photo-wrap").click();
  await expect(page.locator("#lightbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#lightbox")).toBeHidden();
});

test("photo lightbox works from the keyboard", async ({ page }) => {
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  const photo = page.locator("#photo-wrap");
  await photo.focus();
  await page.keyboard.press("Enter");
  const box = page.locator("#lightbox");
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  // Focus comes back to the photo, then Space opens it too.
  await expect(photo).toBeFocused();
  await page.keyboard.press(" ");
  await expect(box).toBeVisible();
});

test("unknown painting slug is a real 404 with a way back", async ({
  page,
}) => {
  const res = await page.goto("/paintings/no-such-painting");
  expect(res?.status()).toBe(404);
  await expect(page.locator(".missing h1")).toBeVisible();
  await expect(page.locator(".missing .eyebrow")).toHaveText(/404/);
  await expect(page.locator('.missing a[href="/#collection"]')).toBeVisible();
});

test("drafts stay out of the gallery and buyer pages", async ({ page }) => {
  // Passes trivially with no drafts. It matters once a draft exists in dev.
  await page.goto("/");
  for (const d of drafts) {
    await expect(
      page.locator(`#gallery-static .card[href="/paintings/${d.slug}"]`),
    ).toHaveCount(0);
    const res = await page.goto(`/paintings/${d.slug}`);
    expect(res?.status()).toBe(404);
  }
});

test("studio pages render their section and new-painting door", async ({
  page,
}) => {
  // Each page has one section reached from the header nav, with no second nav
  // or anchor links. The collection list sits directly in main.
  const pages: Array<[string, string | null, string]> = [
    ["/admin", null, "Collection"],
    ["/admin/banner", "#sec-banner", "Banner"],
    ["/admin/metrics", "#sec-views", "Metrics"],
    ["/admin/guide", "#sec-info", "Guide"],
  ];
  for (const [url, id, current] of pages) {
    await page.goto(url);
    if (id !== null) await expect(page.locator(id)).toBeAttached();
    // The header lists all four pages and marks the current one.
    for (const label of ["Collection", "Banner", "Metrics", "Guide"]) {
      await expect(
        page.locator(".site-nav").getByRole("link", { name: label }),
      ).toBeVisible();
    }
    await expect(
      page.locator(".site-nav").getByRole("link", { name: current }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".admin-tabs")).toHaveCount(0);
  }
  await expect(page.locator(".subnav")).toHaveCount(0);
  // The header button opens a new painting's room.
  await page.goto("/admin");
  await expect(
    page.locator('nav a.nav-cta[href="/admin/paintings/new"]'),
  ).toBeVisible();
  // The API token lives on the Guide page, not the collection.
  await expect(page.locator("#admin-token")).toHaveCount(0);
  await page.goto("/admin/guide");
  await expect(page.locator("#admin-token")).toBeAttached();
});

test("guide drawer fades open and shut, every time", async ({ page }) => {
  await page.goto("/admin/guide");
  // Sample from the click through the last animation frame. A fixed timer
  // can miss either end of the fade when the browser is busy.
  const curve = () =>
    page.locator("#sec-info details").evaluate(async (drawer) => {
      const summary = drawer.querySelector("summary");
      const el = drawer.querySelector(":scope > :not(summary)");
      if (summary === null || el === null)
        throw new Error("Missing guide drawer");
      const opacity = () => Number(getComputedStyle(el).opacity);
      summary.click();
      const vals = [opacity()];
      do {
        await new Promise(requestAnimationFrame);
        vals.push(opacity());
      } while (
        drawer
          .getAnimations({ subtree: true })
          .some((a) => a.playState === "running")
      );
      return vals;
    });
  const opening = await curve();
  expect(opening[0]).toBeLessThan(1);
  expect(opening.at(-1)).toBe(1);
  expect(new Set(opening).size).toBeGreaterThan(2);
  const shutting = await curve();
  expect(shutting[0]).toBe(1);
  expect(shutting.at(-1)).toBe(0);
  expect(new Set(shutting).size).toBeGreaterThan(2);
  await expect(page.locator("#sec-info details")).not.toHaveAttribute(
    "open",
    "",
  );
});

test("admin mode keeps painting-to-painting navigation in reach", async ({
  browser,
}) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const adminPage = await authed.newPage();
  await adminPage.goto(`/paintings/${available[0]?.slug ?? ""}`);
  // Links back to the collection and over to the studio.
  await expect(adminPage.locator('.crumbs a[href="/"]')).toBeVisible();
  await expect(adminPage.locator('#admin-bar a[href="/admin"]')).toBeVisible();
  await authed.close();
});

test("admin mode opens the painting's studio room from the buyer page", async ({
  browser,
}) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const adminPage = await authed.newPage();
  await adminPage.goto(`/paintings/${available[0]?.slug ?? ""}`);
  const door = adminPage.locator(
    `#admin-bar a[href="/admin/paintings/${available[0]?.slug ?? ""}"]`,
  );
  await expect(door).toHaveText("Edit in the studio");
  await door.click();
  await expect(adminPage.locator("#de-title")).toHaveValue(
    available[0]?.title ?? "",
  );
  await authed.close();
});

test("studio room toolbar wears the studio styling", async ({ browser }) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const adminPage = await authed.newPage();
  await adminPage.goto(`/admin/paintings/${available[0]?.slug ?? ""}`);
  // Save and Delete use site styles, not browser defaults.
  await expect(adminPage.locator("#de-save")).toHaveCSS(
    "border-radius",
    "12px",
  );
  // The light-theme primary is clay (--primary #a44a24, or its P3 value).
  // The dark theme uses ink.
  await expect(adminPage.locator("#de-save")).toHaveCSS(
    "background-color",
    /164, 74, 36|0\.622 0\.289 0\.133/,
  );
  await expect(adminPage.locator("#de-del")).toHaveCSS("border-radius", "12px");
  await authed.close();
});

test("service worker serves the worker script but never caches admin", async ({
  page,
}) => {
  const sw = await page.goto("/sw.js");
  expect(sw?.ok()).toBeTruthy();

  const adminCached = async (): Promise<boolean> =>
    page.evaluate(async () => {
      const keys = await caches.keys();
      for (const k of keys) {
        const reqs = await (await caches.open(k)).keys();
        if (reqs.some((r) => new URL(r.url).pathname.startsWith("/admin")))
          return true;
      }
      return false;
    });

  // Control case: a public page is cached after repeat visits.
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/");
  const homeCached = await page.evaluate(async () => {
    const keys = await caches.keys();
    for (const k of keys) {
      const reqs = await (await caches.open(k)).keys();
      if (reqs.some((r) => new URL(r.url).pathname === "/")) return true;
    }
    return false;
  });
  expect(homeCached).toBe(true);

  // Studio pages, both dashboard and painting rooms, are not cached.
  await page.goto("/admin");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/admin");
  await expect(
    page.locator('nav a.nav-cta[href="/admin/paintings/new"]'),
  ).toBeVisible();
  expect(await adminCached()).toBe(false);
  await page.goto("/admin/paintings/new");
  expect(await adminCached()).toBe(false);
});

test("offline inquiry queues on the phone and sends on reconnect", async ({
  page,
}) => {
  expect(available.length).toBeGreaterThan(0);
  let attempts = 0;
  await page.route("**/api/inquiries", async (route) => {
    attempts += 1;
    // The first send fails as if offline, and the retry succeeds.
    if (attempts === 1) return route.abort("failed");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "{}",
    });
  });
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  // iPhones lack Background Sync. Disable the service worker replay so this
  // tests the flush on reconnect instead.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    Object.defineProperty(reg, "sync", {
      value: undefined,
      configurable: true,
    });
  });
  await page.locator("#inquiry-reveal").click();
  await page.locator('#inquiry-form input[name="name"]').fill("Review Buyer");
  await page
    .locator('#inquiry-form input[name="email"]')
    .fill("buyer@example.com");
  await page
    .locator('#inquiry-form textarea[name="message"]')
    .fill("Love this piece.");
  await page.locator('#inquiry-form button[type="submit"]').click();
  await expect(page.locator("#inquiry-status")).toContainText(
    "Saved — it will send",
  );
  expect(attempts).toBe(1);
  // Once back online the queued outbox sends without another tap.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => attempts, { timeout: 10_000 }).toBe(2);
});

test("a saved inquiry survives an expired spam check and sends later", async ({
  page,
}) => {
  expect(available.length).toBeGreaterThan(0);
  const bodies: string[] = [];
  await page.route("**/api/inquiries", async (route) => {
    bodies.push(route.request().postData() ?? "");
    // Offline first; then the saved token has expired (403); then it goes.
    if (bodies.length === 1) return route.abort("failed");
    if (bodies.length === 2) {
      return route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: "Spam check failed" }),
      });
    }
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: "{}",
    });
  });
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  // Page flush only, as on iPhones (see the test above).
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    Object.defineProperty(reg, "sync", {
      value: undefined,
      configurable: true,
    });
  });
  await page.locator("#inquiry-reveal").click();
  await page.locator('#inquiry-form input[name="name"]').fill("Market Buyer");
  await page
    .locator('#inquiry-form input[name="email"]')
    .fill("buyer@example.com");
  await page.locator('#inquiry-form button[type="submit"]').click();
  await expect(page.locator("#inquiry-status")).toContainText(
    "Saved — it will send",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => bodies.length, { timeout: 10_000 }).toBe(2);
  // The note was kept, not dropped as bad input: the next flush sends it.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => bodies.length, { timeout: 10_000 }).toBe(3);
  expect(bodies[2]).toContain("Market Buyer");
  // Delivered once, then gone from the outbox.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(1000);
  expect(bodies.length).toBe(3);
});

test("every gallery painting fills its mat, edge to edge", async ({
  browser,
}) => {
  // Images are width: auto, so the browser draws them at the width sizes
  // names. A sizes value below the slot left a wide empty mat beside the
  // painting.
  for (const width of [960, 1100, 1280, 1875]) {
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
    });
    const page = await context.newPage();
    await page.goto("/");
    const gaps = await page.evaluate(() =>
      [...document.querySelectorAll("#gallery-static .mat")].map((mat) => {
        const img = mat.querySelector("img");
        if (!(mat instanceof HTMLElement) || img === null) return 0;
        const cs = getComputedStyle(mat);
        const inner =
          mat.clientWidth -
          parseFloat(cs.paddingLeft) -
          parseFloat(cs.paddingRight);
        const r = img.getBoundingClientRect();
        // A tall painting may stop at its height cap instead.
        const capped = r.height >= window.innerHeight * 0.8 - 1;
        return capped ? 0 : Math.round(inner - r.width);
      }),
    );
    for (const gap of gaps) expect(gap, `${width}px`).toBeLessThanOrEqual(2);
    await context.close();
  }
});

test("fullscreen view keeps focus inside and closes from its ✕", async ({
  page,
}) => {
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  await page.locator("#photo-wrap").click();
  const box = page.locator("#lightbox");
  await expect(box).toBeVisible();
  // Tab can't wander into the page behind: it reaches the ✕ and stays.
  await page.keyboard.press("Tab");
  await expect(page.locator("#lightbox-close")).toBeFocused();
  // Past the ✕ focus may go to the browser's own toolbar, but never to a
  // link or button on the page behind, which the dialog locks.
  await page.keyboard.press("Tab");
  const behind = await page.evaluate(() => {
    const el = document.activeElement;
    return (
      el !== null &&
      el !== document.body &&
      !document.getElementById("lightbox")?.contains(el)
    );
  });
  expect(behind).toBe(false);
  await page.locator("#lightbox-close").click();
  await expect(box).toBeHidden();
});

test("gallery cards hold their size and horizontal captions before lazy photos load", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  await page.route(/\.(avif|webp)$/i, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });

  await page.addInitScript(() => {
    const win = window as Window & {
      __clsEntries?: Array<{ value: number; hadRecentInput: boolean }>;
    };
    win.__clsEntries = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const ls = entry as PerformanceEntry & {
          value?: number;
          hadRecentInput?: boolean;
        };
        win.__clsEntries?.push({
          value: ls.value ?? 0,
          hadRecentInput: ls.hadRecentInput ?? false,
        });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#gallery-static").scrollIntoViewIfNeeded();

  const beforeLoad = await page.evaluate(() => {
    return [...document.querySelectorAll("#gallery-static .card")]
      .slice(0, 2)
      .map((card) => {
        const img = card.querySelector("img");
        const caption = card.querySelector(".caption");
        const imgRect = img?.getBoundingClientRect();
        const capRect = caption?.getBoundingClientRect();
        return {
          imgW: imgRect?.width ?? 0,
          imgH: imgRect?.height ?? 0,
          capW: capRect?.width ?? 0,
        };
      });
  });

  expect(beforeLoad.length).toBeGreaterThan(0);
  for (const box of beforeLoad) {
    expect(box.imgW).toBeGreaterThan(200);
    expect(box.imgH).toBeGreaterThan(100);
    expect(box.capW).toBeGreaterThan(200);
  }

  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll("#gallery-static .card img")]
            .slice(0, 2)
            .every(
              (el) =>
                el instanceof HTMLImageElement &&
                el.complete &&
                el.naturalWidth > 0,
            ),
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
  await page.waitForTimeout(200);

  const cls = await page.evaluate(() => {
    const win = window as Window & {
      __clsEntries?: Array<{ value: number; hadRecentInput: boolean }>;
    };
    return (win.__clsEntries ?? [])
      .filter((e) => !e.hadRecentInput)
      .reduce((sum, e) => sum + e.value, 0);
  });
  expect(cls).toBeLessThan(0.01);
  await context.close();
});
