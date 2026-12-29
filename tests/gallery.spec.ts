import { expect, test, type Page } from "@playwright/test";
import { SHOW_PRICES } from "../src/lib/site";
import { VENDOR_HASHES } from "../src/lib/vendor-hashes";
import { drafts, published, stubPreviewRenderer } from "./painting-fixtures";

const available = published.filter((p) => !p.sold);
const sold = published.filter((p) => p.sold);

test("gallery and sold archive link each published painting once and keep drafts private", async ({
  page,
}) => {
  expect(available.length).toBeGreaterThan(0);
  expect(
    drafts.length,
    "a draft must exercise the privacy checks",
  ).toBeGreaterThan(0);
  await page.goto("/");
  const catalog = await page.request.get("/catalog.json");
  expect(catalog.ok()).toBe(true);
  const { paintings } = await catalog.json();
  for (const draft of drafts) {
    await expect(
      page.locator(`#main a[href="/paintings/${draft.slug}"]`),
    ).toHaveCount(0);
    expect(paintings).not.toContainEqual(
      expect.objectContaining({ slug: draft.slug }),
    );
    const response = await page.request.get(`/paintings/${draft.slug}`, {
      maxRedirects: 0,
    });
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
  expect(sold.length, "need a sold painting for the archive").toBeGreaterThan(
    0,
  );
  await expect(page.locator("#sold .card")).toHaveCount(sold.length);
  for (const p of sold) {
    expect(paintings).toContainEqual(
      expect.objectContaining({ slug: p.slug, sold: true }),
    );
    await expect(
      page.locator(`#sold .card[href="/paintings/${p.slug}"] .badge.sold`),
    ).toHaveCount(1);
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

test("hover prefetches a card without moving it under reduced motion, then a click opens it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const href = `/paintings/${available[0]?.slug ?? ""}`;
  const card = page.locator(`#gallery-static .card[href="${href}"]`);
  await Promise.all([
    page.waitForRequest((r) => r.url().endsWith(href), { timeout: 10_000 }),
    card.hover(),
  ]);
  expect(page.url().endsWith("/")).toBe(true);
  await expect(card.locator(".mat")).toHaveCSS("transform", "none");
  await card.click();
  await expect(page).toHaveURL(href);
  await expect(page.locator(".info h1")).toHaveText(available[0]?.title ?? "");
});

test("favourites stay usable when AVIF fails and another tab updates the list", async ({
  browser,
}) => {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  await page.route("**/*.avif", (route) => route.abort());
  await page.goto("/");
  for (const section of [".feature", "#gallery-static", "#sold"]) {
    const image = page.locator(section + " a.card img").first();
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        image.evaluate(
          (img: HTMLImageElement) => img.naturalWidth && img.currentSrc,
        ),
      )
      .toMatch(/\.webp$/);
  }
  await page.locator("#sold .heart").first().click();
  const toggle = page.locator("#favourites-toggle");
  await toggle.click();
  const saved = page.locator("#favourites a");
  await saved.focus();
  const other = await context.newPage();
  await other.goto("/");
  await other.locator(".feature .heart").click();
  await expect(saved).toHaveCount(2);
  await expect(saved.last()).toBeFocused();
  await other.locator("#sold .heart").first().click();
  await expect(saved).toHaveCount(1);
  await expect(toggle).toBeFocused();
  await context.close();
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
  const toggle = page.locator("#favourites-toggle");
  await expect(toggle).toBeHidden();
  const tile = page.locator("#gallery-static .tile").last();
  await tile.locator(".heart").click();
  await page.reload();
  await expect(toggle).toBeVisible();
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
  const saved = page.locator("#favourites a");
  await saved.press("Enter");
  await expect(page.locator(".browse-tools .heart")).toBeVisible();
  await page.goBack();
  await expect(saved).toBeFocused();
  await saved.press("Enter");
  await page.locator(".browse-tools .heart").click();
  await page.goBack();
  await expect(page.locator("#favourite-count")).toHaveText("0");
  await expect(page.locator("#favourites")).toBeHidden();
  await expect(toggle).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await tile.locator(".heart").click();
  await expect(toggle).toBeVisible();
  await page.close();
});

// Exercise each rendered buyer state once. The grid checks every title and
// link. The collection tests verify every committed photo and model.
for (const [state, p] of [
  ["measured", available.find((item) => item.measured && item.modelGlb !== "")],
  [
    "unmeasured",
    available.find((item) => !item.measured && item.modelGlb !== ""),
  ],
  ["sold", sold[0]],
] as const) {
  test(`buyer controls for ${state} paintings`, async ({ page }) => {
    if (!p) throw new Error(`Missing ${state} painting fixture`);
    await page.goto(`/paintings/${p.slug}`);
    await expect(page.locator(".info h1")).toHaveText(p.title);
    // Link back to the collection.
    await expect(page.locator('.crumbs a[href="/"]')).toHaveCount(1);
    // The artist's address must not appear in public markup.
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);

    if (p.sold) {
      await expect(page.locator(".sold-note")).toBeVisible();
      // The older listing's early labels still reach the sold painting.
      if (p.slug === "after-rain")
        await expect(page.locator(".earlier-listing a")).toHaveAttribute(
          "href",
          "/paintings/night-reeds",
        );
      await expect(page.locator("#buy-box")).toHaveCount(0);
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
      if (!p.measured) {
        await expect(
          page.getByRole("button", { name: "Interested?" }),
        ).toBeVisible();
        // An estimated model exists. Buyers still need her real measurements.
        expect((await page.request.head(p.modelGlb)).status()).toBe(200);
        await expect(page.locator("#ar-mount")).toHaveCount(0);
        await expect(page.locator("#room-toggle")).toHaveCount(0);
        await expect(page.locator("#room-view")).toHaveCount(0);
        for (const attr of ["data-glb", "data-usdz"]) {
          expect(
            (await page.locator("main.detail").getAttribute(attr)) ?? "",
          ).toBe("");
        }
      } else {
        await expect(page.locator("#room-toggle")).toBeVisible();
        await expect(page.locator("#ar-mount")).toBeVisible();
        await expect(page.locator("main.detail")).toHaveAttribute(
          "data-glb",
          p.modelSrc,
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

test("desktop waits for a visitor and loads the right 3D model after navigation", async ({
  page,
}) => {
  const [target, second] = available.filter(
    (p) => p.modelGlb !== "" && p.measured,
  );
  if (!target || !second)
    throw new Error("Need two measured paintings with models");
  // Keep the whole stage above the fold. Only pointer input should be
  // needed here. The separate small-screen test covers the scroll gate.
  await page.setViewportSize({ width: 1280, height: 1600 });
  const requests = watchModelRequests(page);
  await page.goto(`/paintings/${target.slug}`);
  await expect(page.locator("#inquiry-form ~ #ar-mount")).toHaveCount(1);
  await expect(page.locator("#ar-mount")).toBeInViewport();
  // The intersection callback starts a dynamic import. Let startup requests
  // settle so an eager import can't race the negative assertion.
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([]);
  await expect(page.locator("#ar-stage .ar-skeleton")).toBeInViewport();
  const viewer = page.locator("#ar-stage model-viewer");
  await expect(viewer).toHaveCount(0);

  await page.mouse.move(200, 200);
  await expect(viewer).toHaveAttribute("src", target.modelSrc, {
    timeout: 15_000,
  });
  await expect(viewer).toHaveAttribute("loading", "lazy");
  await expect(viewer).toHaveAttribute("touch-action", "pan-y");
  await expect(viewer).toHaveAttribute("poster", /.+/);

  // Setting src starts the download. Let the viewer finish loading before
  // a page transition asks the GPU for a snapshot of the canvas.
  const stage = page.locator("#ar-stage");
  await expect(stage).toHaveAttribute("data-state", "ready", {
    timeout: 15_000,
  });

  // View Transitions keep the page script alive across navigations, so the
  // viewer has to update to the current painting.
  await page.locator('.crumbs a[href="/"]').click();
  await expect(page).toHaveURL(/\/$/);
  await page.locator(`#main a.card[href="/paintings/${second.slug}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/paintings/${second.slug}/?$`));
  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  await expect(viewer).toHaveAttribute("src", second.modelSrc, {
    timeout: 15_000,
  });
  await expect(stage).toHaveAttribute("data-state", "ready", {
    timeout: 15_000,
  });
});

test("3D model waits for the visitor to scroll to it", async ({ page }) => {
  // On a small phone viewport the AR section starts below the fold.
  await page.setViewportSize({ width: 360, height: 640 });
  const target = available.find((p) => p.measured && p.modelGlb !== "");
  if (!target) throw new Error("Missing measured painting with a model");
  const requests = watchModelRequests(page);
  await page.goto(`/paintings/${target.slug}`);
  const mount = page.locator("#ar-mount");
  await expect(mount).toHaveAttribute("data-wired-src", target.modelSrc);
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
  await page.route(
    (url) => url.pathname.endsWith(".glb"),
    (route) => route.abort(),
    { times: 1 },
  );
  await mount.scrollIntoViewIfNeeded();
  await expect(page.locator("#ar-retry")).toBeVisible({ timeout: 15_000 });
  await page.locator("#ar-retry").click();
  await expect(page.locator("#ar-stage model-viewer")).toHaveJSProperty(
    "loaded",
    true,
    { timeout: 15_000 },
  );
  expect(requests.filter((path) => path === target.modelGlb)).toHaveLength(2);
  expect(requests).toContain(
    `/js/${VENDOR_HASHES["model-viewer.js"]}/model-viewer.js`,
  );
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
  // If the worker takes control between decoding and displaying the original,
  // Chromium reports the cached image again as a second request.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const photo = page.locator("#photo-wrap");
  const preview = await photo
    .locator("picture img")
    .evaluate((img: HTMLImageElement) => img.currentSrc);
  await photo.focus();
  await page.keyboard.press("Enter");
  const box = page.locator("#lightbox");
  await expect(box).toBeVisible();
  const stage = page.locator("#lightbox-stage");
  if (await page.evaluate(() => document.fullscreenEnabled))
    await expect(page.locator("#lightbox-stage:fullscreen")).toBeVisible();
  await expect(stage).toBeFocused();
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
  expect(requests).toContain(original);
  // WebKit also reports the service worker's cache hit when the decoded
  // image replaces the preview. Only the initial request may transfer data.
  const transfers = await full.evaluate((el) =>
    el instanceof HTMLImageElement
      ? performance
          .getEntriesByName(el.currentSrc, "resource")
          .filter((entry) => entry instanceof PerformanceResourceTiming)
          .map((entry) => entry.transferSize)
      : [],
  );
  expect(transfers.length).toBeGreaterThan(0);
  expect(transfers.slice(1).every((bytes) => bytes === 0)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  // Focus comes back to the photo, then Space opens it too.
  await expect(photo).toBeFocused();
  await page.keyboard.press(" ");
  await expect(box).toBeVisible();
  await expect(full).toHaveAttribute("data-zoom", "fit");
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

test("a first visit by QR keeps the localized painting and its photo available offline", async ({
  page,
  context,
}) => {
  const label = "/fr/q/178ab337a2010fed";
  const path = "/fr/paintings/first-thaw";
  await page.goto(label);
  await expect(page).toHaveURL(path);
  const picture = page.locator("#photo-wrap img").first();
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const src = await picture.evaluate((img: HTMLImageElement) => img.currentSrc);
  await expect
    .poll(() =>
      page.evaluate(
        async ([path, src]) =>
          !!(await caches.match(path)) &&
          !!(await caches.match(src)) &&
          !!(await caches.match("/fr")),
        [path, src] as const,
      ),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.goto(label, { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(path);
  await expect(page.locator("h1")).toHaveText("Premier dégel");
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  // A first-time visitor has never opened the gallery. Its HTML, design
  // and interactions should still be available in the scanned language.
  await page.locator('.crumbs a[href="/fr"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("#gallery-static")).toHaveCSS("display", "grid");
  await page.locator("#gallery-static .heart").first().click();
  await expect(page.locator("#favourite-count")).toHaveText("1");
});

test("offline gallery keeps the last price seen online and never caches admin", async ({
  page,
  context,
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

  // Simulate the price in the installation copy predating the next visit.
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.evaluate(async () => {
    const name = (await caches.keys()).find((key) => key.endsWith("-static"));
    if (!name) throw new Error("Missing install cache");
    const cache = await caches.open(name);
    const home = await cache.match("/");
    if (!home) throw new Error("Missing installed homepage");
    const old = (await home.text()).replace("$125 CAD", "$90 CAD");
    await cache.put(
      "/",
      new Response(old, { headers: { "content-type": "text/html" } }),
    );
  });
  const cachedHome = () =>
    page.evaluate(async () => (await caches.match("/"))?.text());
  expect(await cachedHome()).toContain("$90 CAD");
  await page.reload();
  const price = page.locator('a.card[href="/paintings/first-thaw"] .price');
  await expect(price).toHaveText("$125 CAD");
  await expect.poll(cachedHome).toContain("$125 CAD");
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(price).toHaveText("$125 CAD");
  await context.setOffline(false);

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

test("without background sync a late check wakes the homepage and a pending inquiry retries", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await stubPreviewRenderer(page);
  const notes: Record<string, unknown>[] = [];
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/inquiries", async (route) => {
    notes.push(route.request().postDataJSON());
    if (notes.length === 1) return route.abort("failed");
    if (notes.length === 2) {
      await held;
      return route.fulfill({ status: 403, json: {} });
    }
    if (notes.length === 3)
      return route.fulfill({
        status: 503,
        headers: { "Retry-After": "60" },
        json: { pending: true },
      });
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
  // Navigate to a fresh document, losing every listener from the painting.
  await page.route("**/api/status", (route) =>
    route.fulfill({ json: { turnstileSiteKey: "local-test" } }),
  );
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.turnstile = {
      render(selector, options) {
        this.send = options.callback;
        window.addEventListener("complete-check",()=>this.send("home-token"),{once:true});
        return "widget";
      },
      reset() {this.send("new-token")}
    }`,
    }),
  );
  await page.clock.install();
  await page.goto("/");
  await expect(page.locator("#outbox-turnstile")).toHaveAttribute(
    "data-turnstile-wired",
    "1",
  );
  await page.waitForLoadState("networkidle");
  await page.clock.fastForward(16_000);
  await expect.poll(() => notes.length).toBe(2);
  expect(notes[1]?.turnstileToken).toBe("");
  // Completing the check before the refusal arrives must also wake the
  // queue. No new page, online event or second click.
  await page.evaluate(() => window.dispatchEvent(new Event("complete-check")));
  release();
  await expect.poll(() => notes.length).toBe(3);
  expect(notes[2]).toMatchObject({
    topic: "privacy",
    message: "How long are messages kept?",
    turnstileToken: "home-token",
  });
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#outbox-pending")).toBeVisible();
  await page.clock.fastForward(62000);
  await expect.poll(() => notes.length).toBe(4);
  expect(notes[3]?.turnstileToken).toBe("new-token");
  await expect(page.locator("#outbox-pending")).toBeHidden();
  await expect(page.locator("#outbox-result")).toContainText(
    "sent to the artist",
  );
  await page.close();
});

test("an HTML reply keeps the note and a failed spam check retries on a new page", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const notes: {
    submissionId: string;
    turnstileToken: string;
    message: string;
  }[] = [];
  await page.route("**/api/inquiries", (route) => {
    notes.push(route.request().postDataJSON());
    if (notes.length === 1)
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<html>Unavailable</html>",
      });
    if (notes.length === 2) return route.fulfill({ status: 403, json: {} });
    if (notes.length === 3) return route.fulfill({ status: 201, json: {} });
    return route.fulfill({ status: 201, json: { ok: true, repeat: true } });
  });
  await page.goto("/paintings/first-thaw");
  await page.locator("#inquiry-reveal").click();
  const form = page.locator("#inquiry-form");
  await form.locator('[name="name"]').fill("Camille");
  await form.locator('[name="email"]').fill("buyer@local.test");
  await form.locator("textarea").fill("Is it available?");
  await form.locator('[type="submit"]').click();
  await expect(form.locator("#inquiry-status")).toContainText(
    "Saved on this device",
  );
  await expect(form.locator("textarea")).toHaveValue("Is it available?");

  // A fresh document has no retry timer from the original submission.
  let checks = 0;
  await page.route("**/api/status", (route) =>
    ++checks === 1
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { turnstileSiteKey: "local" } }),
  );
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.turnstile = {
        render(selector, options) {
          this.send = options.callback;
          this.send("fresh");
          return "widget";
        },
        reset() { this.send("next"); }
      }`,
    }),
  );
  await page.clock.install();
  await page.goto("/");
  for (const count of [2, 3]) {
    await expect.poll(() => notes.length).toBe(count);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#outbox-pending")).toBeVisible();
    await expect(page.locator("#outbox-result")).toBeHidden();
    await page.clock.fastForward(62000);
  }
  await expect(page.locator("#outbox-result")).toContainText(
    "sent to the artist",
  );
  expect(notes.map((note) => note.turnstileToken)).toEqual([
    "",
    "",
    "fresh",
    "next",
  ]);
  expect(new Set(notes.map((note) => note.submissionId)).size).toBe(1);
  expect(notes[3]?.message).toBe("Is it available?");
  await page.close();
});

test("a dropped inquiry retries while the browser stays online without background sync", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await stubPreviewRenderer(page);
    const ids: string[] = [];
    await page.route("**/api/inquiries", (r) => {
      ids.push(r.request().postDataJSON().submissionId);
      return ids.length < 3
        ? r.abort()
        : r.fulfill({ status: 201, json: { ok: true } });
    });
    await page.goto("/paintings/first-thaw");
    await page.locator("#inquiry-reveal").click();
    const form = page.locator("#inquiry-form");
    await form.locator('[name="name"]').fill("Ada");
    await form.locator('[name="email"]').fill("ada@resend.dev");
    await form.locator("textarea").fill("Can I pick this up?");
    await page.clock.install();
    await form.locator('[type="submit"]').click();
    await expect(form.locator("#inquiry-status")).toContainText("Saved");
    for (const count of [2, 3]) {
      await page.waitForLoadState("networkidle");
      await page.clock.fastForward(62000);
      await expect.poll(() => ids.length).toBe(count);
      await expect(
        page.locator(count === 2 ? "#outbox-pending" : "#inquiry-status"),
      ).toBeVisible();
    }
    await expect(form.locator("#inquiry-status")).toContainText(
      "sent to the artist",
    );
    expect(ids[0]).toMatch(/^[a-f0-9-]{36}$/);
    expect(new Set(ids).size).toBe(1);
  } finally {
    await page.close();
  }
});

test("losing signal before opening Interested still saves and retries the note", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const context = page.context();
  await stubPreviewRenderer(page);
  await page.goto("/paintings/first-thaw");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.locator("#inquiry-reveal").click();
  const form = page.locator("#inquiry-form");
  await form.locator('[name="name"]').fill("Market Buyer");
  await form.locator('[name="email"]').fill("buyer@local.test");
  await form.locator("textarea").fill("Can I collect it in person?");
  await form.locator('button[type="submit"]').click();
  await expect(form.locator("#inquiry-status")).toContainText(
    "Saved on this device",
  );
  const revised = "Can you ship it instead?";
  await form.locator("textarea").fill(revised);
  await expect(form.locator("#inquiry-status")).toContainText(
    "changes haven’t been sent",
  );
  const notes: unknown[] = [];
  await context.route("**/api/inquiries", (route) => {
    notes.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { ok: true } });
  });
  await context.setOffline(false);
  await expect(form.locator("#inquiry-status")).toContainText(
    "earlier note was sent",
  );
  expect(notes[0]).toMatchObject({
    message: "Can I collect it in person?",
    slug: "first-thaw",
    paintingFile: "src/content/paintings/1943x1967.md",
    labelPath: expect.stringMatching(/^\/q\/[0-9a-f]{16}$/),
  });
  await expect(form.locator("textarea")).toHaveValue(revised);
  await form.locator('button[type="submit"]').click();
  await expect(form.locator("#inquiry-status")).toContainText(
    "sent to the artist",
  );
  expect(notes).toHaveLength(2);
  expect(notes[1]).toMatchObject({ message: revised });
  await page.close();
});

test("a manual retry and a correction use the original queue in writing order", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await stubPreviewRenderer(page);
    const [pickupId, shippingId] = [
      "ffffffff-ffff-4fff-bfff-ffffffffffff",
      "00000000-0000-4000-8000-000000000000",
    ] as const;
    const posted: string[] = [];
    let accepting = false;
    await page.route("**/api/inquiries", (route) => {
      const { submissionId, message } = route.request().postDataJSON();
      posted.push(message + " " + submissionId);
      return route.fulfill({
        status: accepting ? 201 : 503,
        json: { ok: accepting },
      });
    });
    await page.goto("/paintings/first-thaw");
    await page.locator("#inquiry-reveal").click();
    const form = page.locator("#inquiry-form");
    await form.locator("[name=name]").fill("Market Buyer");
    await form.locator("[name=email]").fill("buyer@local.test");
    // Make key order the opposite of send order.
    const nextId = (id: string) =>
      page.evaluate((id) => {
        Object.defineProperty(crypto, "randomUUID", { value: () => id });
      }, id);
    await nextId(pickupId);
    const submit = form.locator("button[type=submit]");
    await form.locator("textarea").fill("Pickup");
    await submit.click();
    await expect(page.locator("#inquiry-status")).toContainText(
      "Saved on this device",
    );
    // Undoing an edit is still a retry, not a second copy to deliver.
    await form.locator("textarea").fill("Ship");
    await form.locator("textarea").fill("Pickup");
    await expect(page.locator("#inquiry-status")).toContainText(
      "Saved on this device",
    );
    await submit.click();
    await expect.poll(() => posted.length).toBe(2);
    // A new document has no previous form state. The outbox still knows
    // that a correction has to wait for the pending pickup request.
    await page.reload();
    await expect.poll(() => posted.length).toBe(3);
    await page.locator("#inquiry-reveal").click();
    await form.locator("[name=name]").fill("Market Buyer");
    await form.locator("[name=email]").fill("buyer@local.test");
    await nextId(shippingId);
    await form.locator("textarea").fill("Ship instead");
    await submit.click();
    await expect.poll(() => posted.length).toBe(4);
    const original = "Pickup " + pickupId;
    expect(posted).toEqual([original, original, original, original]);
    accepting = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.locator("#inquiry-status")).toContainText(
      "sent to the artist",
    );
    await expect(form.locator("textarea")).toHaveValue("");
    expect(posted.slice(4)).toEqual([original, "Ship instead " + shippingId]);
  } finally {
    await page.close();
  }
});

test("an offline inquiry survives an expired spam check and leaves the outbox on delivery", async ({
  browser,
}) => {
  // Keep both requests and retries on the page's mocked connection.
  const page = await browser.newPage({ serviceWorkers: "block" });
  expect(available.length).toBeGreaterThan(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await stubPreviewRenderer(page);
  const bodies: string[] = [];
  await page.route("**/api/inquiries", async (route) => {
    bodies.push(route.request().postData() ?? "");
    // Timeout on submit, expired spam check, temporary rate limit, then success.
    if (bodies.length === 1) return route.fulfill({ status: 408, body: "" });
    if (bodies.length === 3) return route.fulfill({ status: 429, body: "" });
    if (bodies.length === 2) {
      return route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: "Spam check failed" }),
      });
    }
    return route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto(`/paintings/${available[0]?.slug ?? ""}`);
  await page.locator("#inquiry-reveal").click();
  await page.locator('#inquiry-form input[name="name"]').fill("Market Buyer");
  await page
    .locator('#inquiry-form input[name="email"]')
    .fill("buyer@local.test");
  await page
    .locator('#inquiry-form textarea[name="message"]')
    .fill("Love this piece.");
  await page.locator('#inquiry-form button[type="submit"]').click();
  await expect(page.locator("#inquiry-status")).toContainText(
    "Saved on this device",
  );
  expect(bodies).toHaveLength(1);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => bodies.length, { timeout: 10_000 }).toBe(2);
  // The note was kept, not dropped as bad input: the next flush sends it.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => bodies.length, { timeout: 10_000 }).toBe(3);
  await expect(page.locator("#outbox-pending")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("#inquiry-status")).toContainText(
    "sent to the artist",
  );
  expect(bodies[3]).toContain("Market Buyer");
  expect(bodies[3]).toContain("Love this piece.");
  // Wait for deletion from IndexedDB, not just the HTTP response.
  await expect
    .poll(() => page.context().storageState({ indexedDB: true }))
    .toMatchObject({
      origins: [
        {
          indexedDB: [
            {
              name: "gallery-outbox",
              stores: [{ name: "posts", records: [] }],
            },
          ],
        },
      ],
    });
  expect(bodies).toHaveLength(4);
  await page.close();
});

test("expired and rejected inquiries stay visible after another note succeeds", async ({
  browser,
}) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const sent: string[] = [];
  let retryReady = false;
  await page.route("**/api/inquiries", (route) => {
    const message = route.request().postDataJSON().message;
    sent.push(message);
    return route.fulfill({
      status:
        message === "unlisted"
          ? 400
          : message === "later" && !retryReady
            ? 503
            : 201,
      json: { ok: true },
    });
  });
  await page.goto("/");
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("gallery-outbox", 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("posts", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("posts", "readwrite");
      const store = tx.objectStore("posts");
      for (const [id, message] of [
        "old",
        "unlisted",
        "delivered",
        "later",
      ].entries()) {
        store.add({
          id: String(id),
          path: "/api/inquiries",
          ts: id ? Date.now() : 0,
          body: JSON.stringify({ message }),
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await expect.poll(() => sent).toEqual(["unlisted", "delivered", "later"]);
  await expect(page.locator("#outbox-pending")).toBeVisible();
  const result = page.locator("#outbox-result");
  await expect(result).toBeInViewport();
  await expect(result).toContainText("30 days");
  await expect(result).toContainText("couldn’t be sent");
  await expect(result).not.toContainText("sent to the artist");
  await result.getByRole("button").click();
  await expect(result).toBeHidden();
  // After dismissal the next delivery can be announced in the same page.
  retryReady = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("#outbox-pending")).toBeHidden();
  await expect(result).toBeVisible();
  await expect(result).toContainText("sent to the artist");
  await expect(result).not.toContainText("couldn’t be sent");
  await page.reload();
  await expect(result).toBeHidden();
  await page.close();
});

test("every gallery painting fills its mat, edge to edge", async ({ page }) => {
  // Images are width: auto, so the browser draws them at the width sizes
  // names. A sizes value below the slot left a wide empty mat beside the
  // painting.
  await page.goto("/");
  for (const width of [960, 1100, 1280, 1875]) {
    await page.setViewportSize({ width, height: 1000 });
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
  }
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

  // Hold the actual responses until after the first measurement, even on fast machines.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\.(avif|webp)$/i, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#gallery-static").scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const images = page.locator("#gallery-static .card img");
  const measure = () =>
    images.evaluateAll((nodes) =>
      nodes.slice(0, 2).map((img) => {
        const { width, height, top } = img.getBoundingClientRect();
        const caption = img.closest(".card")?.querySelector(".caption");
        return {
          width,
          height,
          top: top + scrollY,
          caption: caption?.clientWidth ?? 0,
        };
      }),
    );
  const before = await measure();
  expect(before).toHaveLength(2);
  for (const box of before) {
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeGreaterThan(100);
    expect(box.caption).toBeGreaterThan(200);
  }
  await expect(images.first()).toHaveJSProperty("complete", false);
  release();
  await images.evaluateAll((nodes) =>
    Promise.all(
      nodes.slice(0, 2).map((img) => {
        if (!(img instanceof HTMLImageElement))
          throw new Error("Missing painting photo");
        return img.decode();
      }),
    ),
  );
  expect(await measure()).toEqual(before);
  await context.close();
});

test("a phone tap closes the fitted fullscreen painting", async ({
  browser,
}) => {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  await page.goto("/paintings/night-reeds");
  await page.locator("#photo-wrap").tap();
  const photo = page.locator("#lightbox-img");
  await expect(photo).toHaveAttribute("data-zoom", "fit");
  await photo.tap();
  await expect(page.locator("#lightbox")).toBeHidden();
  await page.close();
});

test("slow navigation shows progress and Back resumes at the keyboard's card", async ({
  browser,
}) => {
  // A controlling worker can answer the navigation without passing
  // through Playwright's deliberately held network request.
  const page = await browser.newPage({
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  await stubPreviewRenderer(page);
  await page.goto("/");
  const card = page.locator("#gallery-static a.card").nth(2);
  const href = await card.getAttribute("href");
  if (!href) throw new Error("No card");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**" + href, async (route) => {
    await held;
    await route.continue();
  });
  const progress = page.locator("#page-progress");
  await card.focus();
  const top = await page.evaluate(() => scrollY);
  try {
    await Promise.all([page.waitForRequest("**" + href), card.press("Enter")]);
    await expect(progress).toHaveText("Loading…");
  } finally {
    release();
  }
  await expect(page).toHaveURL(href);
  await expect(progress).toBeEmpty();
  await page.goBack();
  await expect(card).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0);
  await page.keyboard.press("Tab");
  await expect(page.locator("#gallery-static .heart").nth(2)).toBeFocused();
  await page.close();
});
