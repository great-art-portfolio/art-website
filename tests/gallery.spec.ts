import { expect, test, type Page } from "@playwright/test";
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
  for (const draft of drafts) {
    await expect(
      page.locator(`#main a.card[href="/paintings/${draft.slug}"]`),
    ).toHaveCount(0);
    const response = await page.request.get(`/paintings/${draft.slug}`);
    expect(response.status(), draft.title).toBe(404);
  }
  // The sold archive has its own cards below the available work.
  const collection = page.locator(".hero .feature, #gallery-static");
  await expect(collection.locator("a.card")).toHaveCount(available.length);
  await expect(page.locator(".hero .feature .card")).toHaveCount(1);
  for (const p of available) {
    const card = collection.locator(`a.card[href="/paintings/${p.slug}"]`);
    await expect(card).toHaveCount(1);
    await expect(card.locator(".caption-title")).toHaveText(p.title);
    await expect(card.locator("img")).toHaveAttribute("alt", /\S/);
  }
});

test("the mat hugs every photo shape at zoom", async ({ page }) => {
  // A short viewport simulates high zoom. With the height capped, the box
  // should still match the photo's aspect ratio for squares and portraits.
  await page.setViewportSize({ width: 1400, height: 500 });
  await page.goto("/");
  const imgs = page.locator("#gallery-static .card .mat img");
  await expect(imgs.first()).toHaveCSS("object-fit", "contain");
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

test("a saved painting stays saved through a swipe and returns to the same gallery spot", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  await page.goto("/");
  const tile = page.locator("#gallery-static .tile").last();
  await tile.locator(".heart").click();
  await page.reload();
  await expect(page.locator("#favourite-count")).toHaveText("1");
  await tile.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const top = await page.evaluate(() => scrollY);
  expect(top).toBeGreaterThan(500);
  await tile.locator("a.card").click();
  await expect(page.locator(".browse-tools .heart")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const next = await page
    .locator('[data-neighbour="next"]')
    .getAttribute("href");
  const cdp = await page.context().newCDPSession(page);
  const photo = page.locator("#photo-wrap[data-swipe]");
  // CDP sends raw touch events, even if the page transition is still on top.
  await photo.tap({ trial: true });
  const frame = await photo.boundingBox();
  if (!frame) throw new Error("No painting");
  const y = frame.y + frame.height / 2;
  for (const x of [300, 240, 180, 120, 60, 0]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: x === 300 ? "touchStart" : x ? "touchMove" : "touchEnd",
      touchPoints: x ? [{ x, y, id: 1 }] : [],
    });
  }
  await expect(page).toHaveURL(next ?? "");
  await page.locator('.crumbs a[href="/"]').click();
  await expect(tile).toBeInViewport();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0);
  await page.locator("#favourites-toggle").click();
  const painting = tile.locator("a.card img");
  await expect(painting).toHaveJSProperty("complete", true);
  await expect(page.locator("#favourites img")).toHaveJSProperty(
    "src",
    await painting.evaluate((img) =>
      img instanceof HTMLImageElement ? img.currentSrc : "",
    ),
  );
  await page.locator("#favourites a").click();
  await page.locator(".browse-tools .heart").click();
  await page.goBack();
  await expect(page.locator("#favourites")).toBeVisible();
  await expect(page.locator("#favourite-count")).toHaveText("0");
  await page.close();
});

// Exercise each rendered buyer state once. The grid checks every title and
// link. The collection tests verify every committed photo and model.
for (const p of [
  available.find((item) => item.measured && item.modelGlb !== ""),
  available.find((item) => !item.measured || item.modelGlb === ""),
  sold[0],
]) {
  if (!p) continue;
  test(`painting page for "${p.title}" carries its contract`, async ({
    page,
  }) => {
    await page.goto(`/paintings/${p.slug}`);
    await expect(page.locator(".info h1")).toHaveText(p.title);
    // Link back to the collection.
    await expect(page.locator('.crumbs a[href="/"]')).toHaveCount(1);
    await expect(page.locator("#pg-share")).toHaveCount(0);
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

function watchModelRequests(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith("model-viewer.js") || path.endsWith(".glb"))
      requests.push(path);
  });
  return requests;
}

test("the wall preview follows the inquiry form and waits for a visitor on desktop", async ({
  page,
}) => {
  const target = available.find((p) => p.modelGlb !== "" && p.measured);
  if (!target) throw new Error("Missing measured painting with a model");
  // Keep the whole stage above the fold. Only pointer input should be
  // needed here. The separate small-screen test covers the scroll gate.
  await page.setViewportSize({ width: 1280, height: 1600 });
  const requests = watchModelRequests(page);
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
  await page.locator("#ar-front").click();
  await expect(viewer).toHaveJSProperty("cameraOrbit", "0deg 90deg 100%");
  await page.locator("#ar-reset").click();
  await expect(viewer).toHaveJSProperty("cameraOrbit", "-25deg 85deg 100%");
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

test("3D model waits for the visitor to scroll to it", async ({ page }) => {
  // On a small phone viewport the AR section starts below the fold.
  await page.setViewportSize({ width: 360, height: 640 });
  const target = available.find((p) => p.measured && p.modelGlb !== "");
  if (!target) throw new Error("Missing measured painting with a model");
  const requests = watchModelRequests(page);
  await page.goto(`/paintings/${target.slug}`);
  const mount = page.locator("#ar-mount");
  await expect(mount).toHaveAttribute("data-wired-src", target.modelGlb);
  await expect(mount).toBeVisible();
  await expect(mount).not.toBeInViewport();
  // Seeing just the heading or the top edge below the inquiry form
  // must not start the renderer while the visitor is doing something else.
  await page.mouse.move(100, 100);
  const stage = page.locator("#ar-stage");
  await stage.evaluate((el) =>
    window.scrollBy({
      top: el.getBoundingClientRect().top - innerHeight - 12,
      behavior: "instant",
    }),
  );
  await expect(mount).toBeInViewport();
  await expect(stage).not.toBeInViewport();
  await stage.evaluate((el) =>
    window.scrollBy({
      top: el.getBoundingClientRect().top - innerHeight + 80,
      behavior: "instant",
    }),
  );
  await expect(stage).toBeInViewport();
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([]);

  // A dropped model download needs a real second request on retry.
  await page.route("**/*.glb", (route) => route.abort(), { times: 1 });
  await mount.scrollIntoViewIfNeeded();
  await expect(page.locator("#ar-retry")).toBeVisible({ timeout: 15_000 });
  await page.locator("#ar-retry").click();
  await expect(page.locator("#ar-stage model-viewer")).toHaveJSProperty(
    "loaded",
    true,
    { timeout: 15_000 },
  );
  expect(requests.filter((path) => path === target.modelGlb)).toHaveLength(2);
  expect(requests).toContain("/js/model-viewer.js");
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

test("fullscreen reuses the photo until keyboard zoom needs the original", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [];
  page.on("request", (request) =>
    requests.push(new URL(request.url()).pathname),
  );
  await page.goto("/paintings/night-reeds");
  const photo = page.locator("#photo-wrap");
  const preview = await photo
    .locator("picture img")
    .evaluate((img: HTMLImageElement) => img.currentSrc);
  await photo.focus();
  await page.keyboard.press("Enter");
  const box = page.locator("#lightbox");
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  const full = page.locator("#lightbox-img");
  const original = await full.getAttribute("data-original");
  expect(original).toBeTruthy();
  await expect(full).toHaveAttribute("data-zoom", "fit");
  await expect(full).toHaveJSProperty("currentSrc", preview);
  expect(requests).not.toContain(original);
  await page.keyboard.press("=");
  await page.keyboard.press("=");
  await expect(full).toHaveJSProperty(
    "naturalWidth",
    Number(await full.getAttribute("data-pixels")),
  );
  expect(requests.filter((url) => url === original)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  // Focus comes back to the photo, then Space opens it too.
  await expect(photo).toBeFocused();
  await page.keyboard.press(" ");
  await expect(box).toBeVisible();
  await expect(full).toHaveAttribute("data-zoom", "fit");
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
  const token = page.locator("#admin-token");
  await expect(token).toBeHidden();
  const opening = await curve();
  await expect(token).toBeVisible();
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

test("admin mode opens the painting's studio room from the buyer page", async ({
  browser,
}) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const adminPage = await authed.newPage();
  await adminPage.goto(`/paintings/${available[0]?.slug ?? ""}`);
  await expect(adminPage.locator('.crumbs a[href="/"]')).toBeVisible();
  await expect(adminPage.locator('#admin-bar a[href="/admin"]')).toBeVisible();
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

test("a blocked service worker cannot stall the saved confirmation or retry", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const notes: Record<string, unknown>[] = [];
  await page.route("**/api/inquiries", async (route) => {
    notes.push(route.request().postDataJSON());
    if (notes.length === 1) return route.abort("failed");
    return route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto("/privacy");
  await page.locator("main a").click();
  const form = page.locator("#inquiry-form");
  await form.locator('[name="name"]').fill("Camille");
  await form.locator('[name="email"]').fill("camille@resend.dev");
  await form.locator("textarea").fill("How long are messages kept?");
  const button = form.locator('button[type="submit"]');
  await button.click();
  await expect(form.locator("#inquiry-status")).toContainText("Saved");
  await expect(button).toBeEnabled();
  expect(notes).toHaveLength(1);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => notes.length).toBe(2);
  expect(notes[1]).toMatchObject({
    topic: "privacy",
    message: "How long are messages kept?",
  });
  await page.close();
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
  const box = page.locator("#lightbox");
  await expect(box).toBeHidden();
  await page.locator("#photo-wrap").click();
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
