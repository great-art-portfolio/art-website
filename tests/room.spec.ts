import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function holdImages(page: Page, pattern: string) {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await gate;
    await route.continue();
  });
  return () => release?.();
}

test("the hidden room preloads at low priority while the main painting is downloading", async ({
  page,
}) => {
  // Hold the main AVIF so a preload that waits for window.load can't pass.
  const release = await holdImages(page, "**/_astro/*.avif");
  try {
    await page.goto("/paintings/night-reeds", {
      waitUntil: "domcontentloaded",
    });
    const painting = page.locator("#photo-wrap picture img");
    await expect(painting).toHaveAttribute("fetchpriority", "high");
    const room = page.locator("#room-view");
    const images = room.locator("img");
    await expect(images).toHaveCount(3);
    for (const image of await images.all()) {
      await expect(image).toHaveAttribute("fetchpriority", "low");
    }
    await expect
      .poll(() =>
        images.evaluateAll((imgs) =>
          imgs.every(
            (img) =>
              img instanceof HTMLImageElement &&
              img.complete &&
              img.naturalWidth > 0,
          ),
        ),
      )
      .toBe(true);
    await expect(room).toBeHidden();
    await expect(painting).toHaveJSProperty("complete", false);
  } finally {
    release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("a broken room preload retries and a persistent outage keeps the painting visible", async ({
  page,
}) => {
  const path = "/paintings/night-reeds";
  await page.goto(path);
  const room = page.locator("#room-view");
  const art = room.locator(".room-painting");
  const src = await art.evaluate((img: HTMLImageElement) => img.src);
  const toggle = page.locator("#room-toggle");
  await page.route(src, (route) => route.abort());
  await page.reload();
  await toggle.click();
  await expect(room).toBeVisible();
  await expect(art).toHaveJSProperty("naturalWidth", 800);
  const choices = page.locator("#room-select");
  const recovered = await art.getAttribute("src");
  await choices.selectOption("/paintings/prairie-moon");
  await expect(page.locator("#comparison")).toBeVisible();
  await page.locator("#compare-back").click();
  await expect(art).toHaveAttribute("src", recovered!);
  await expect(art).toHaveJSProperty("naturalWidth", 800);
  await page.unroute(src);
  const alt = choices.locator('option[value="/paintings/first-thaw"]');
  const other = await alt.evaluate(
    (o) => new URL(o.getAttribute("data-src") ?? "", location.href).href,
  );
  await page.route(other, (r) => r.abort(), { times: 1 });
  await choices.selectOption("/paintings/first-thaw");
  const error = page.locator("#room-options [role=status]");
  await expect(error).toBeVisible();
  await page.locator("#room-close").click();
  await toggle.click();
  await expect(choices).toBeVisible();
  await expect(error).toBeHidden();
  await page.route("**/rooms/living-room-*.webp*", (route) => route.abort());
  await page.reload();
  await toggle.click();
  await expect(page.locator("#room-error")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(room).toBeHidden();
  await expect(page.locator("#room-options")).toBeHidden();
  await page.unroute("**/rooms/living-room-*.webp*");
  await toggle.click();
  await expect(room).toBeVisible();
  await expect(page.locator("#room-error")).toBeHidden();
  await expect(room.locator(".room-bg")).toHaveJSProperty("complete", true);
  expect(
    await room
      .locator(".room-bg")
      .evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
});

test("a slow room cannot open comparison controls on the next painting", async ({
  page,
}) => {
  await page.goto("/paintings/first-thaw");
  // Hold the room decode until the client router has swapped the paintings.
  const release = await page.evaluateHandle(() => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    for (const img of document.querySelectorAll<HTMLImageElement>(
      "#room-view img",
    ))
      img.decode = () => held;
    return finish;
  });
  await page.locator("#room-toggle").click();
  await page.locator('[data-neighbour="previous"]').click();
  await expect(page).toHaveURL(/\/paintings\/shoreline$/);
  await release.evaluate((finish) => finish());
  await expect(page.locator("#room-toggle")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#room-options")).toBeHidden();
  await expect(page.locator("#inquiry-reveal")).toBeVisible();
});

// Visibility stays on until the fade out ends. Wait for the layer's own
// transitions in either direction. Reduced motion retains the opacity fade.
async function waitForRoomFade(room: Locator) {
  await room.evaluate(async (layer) => {
    await Promise.all(layer.getAnimations().map((a) => a.finished));
  });
}

/** The painting hangs at true size in the rendered living room. */
test("a painting hangs at true size in the room view", async ({ page }) => {
  await page.goto("/paintings/night-reeds");
  const room = page.locator("#room-view");
  const photo = page.locator("#photo-wrap");
  const toggle = page.locator("#room-toggle");
  // The fixed gallery predates close-ups. Add a scoped strip where the
  // painting template renders it, immediately after the retry notice.
  await page.locator("#photo-error").evaluate((notice) => {
    const strip = notice.cloneNode(false);
    if (!(strip instanceof HTMLElement)) throw new Error("No photo notice");
    strip.id = "detail-strip";
    strip.hidden = false;
    strip.textContent = "Close-up";
    notice.insertAdjacentElement("afterend", strip);
  });
  const strip = page.locator("#detail-strip");
  await expect(strip).toBeVisible();
  // The painting first; the room is one tap away, on the size line.
  await expect(room).toBeHidden();
  await expect(toggle).toHaveText("See it in a room");
  const before = await photo.boundingBox();
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#room-close")).toBeFocused();
  await waitForRoomFade(room);
  await expect(room).toBeVisible();
  await expect(room).toHaveCSS("opacity", "1");
  await expect(photo).toHaveClass(/in-room/);
  await expect(toggle).toHaveText("Show the painting");
  // The room fills the photo's own frame: its size doesn't change, so
  // nothing below it moves. (The tap may scroll the page.)
  const after = await photo.boundingBox();
  expect(after?.width).toBeCloseTo(before?.width ?? 0, 1);
  expect(after?.height).toBeCloseTo(before?.height ?? 0, 1);
  const art = room.locator(".room-painting");
  await expect(art).toHaveAttribute("alt", /Night Reeds above a sofa/);
  // The room, painting and light map all load.
  await expect
    .poll(() =>
      room
        .locator("img")
        .evaluateAll((imgs) =>
          imgs.every(
            (i) => i instanceof HTMLImageElement && i.naturalWidth > 0,
          ),
        ),
    )
    .toBe(true);
  // 12 in across, at the render's 406.5 px a metre on a 2000 px room.
  const share = await room.evaluate((el) => {
    const stage = el.querySelector(".room-stage")?.getBoundingClientRect();
    const box = el.querySelector(".room-art")?.getBoundingClientRect();
    return stage && box ? box.width / stage.width : 0;
  });
  expect(share).toBeCloseTo((12 * 0.0254 * 406.504) / 2000, 3);
  await expect(room).toContainText("True size");
  // At the same viewing distance a 36-inch canvas is three times as wide.
  const stage = room.locator(".room-stage");
  const camera = await stage.getAttribute("style");
  const original = await art.boundingBox();
  await page.locator("#room-select").selectOption("/paintings/prairie-moon");
  await expect(art).toHaveAttribute("alt", /Prairie Moon/);
  await expect(stage).toHaveAttribute("style", camera ?? "");
  expect((await art.boundingBox())?.width).toBeCloseTo(
    3 * (original?.width ?? 0),
    0,
  );
  await expect(page.locator("#compare-link")).toHaveAttribute(
    "href",
    "/paintings/prairie-moon",
  );
  await expect(page.locator("#compare-title")).toHaveText("Prairie Moon");
  await expect(strip).toBeHidden();
  await expect(page.locator("#inquiry-reveal")).toBeHidden();
  await page.locator("#compare-back").click();
  await expect(art).toHaveAttribute("alt", /Night Reeds/);
  await expect(page.locator("#inquiry-reveal")).toBeVisible();
  // A second click during the fade must neither reopen the room nor zoom.
  await page.locator("#room-close").dblclick();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#lightbox")).toBeHidden();
  await waitForRoomFade(room);
  await expect(room).toBeHidden();
  await expect(photo).not.toHaveClass(/in-room/);
  await expect(strip).toBeVisible();
  await expect(photo).toBeFocused();
});

test("landscape phone holds painting frame size before load and keeps room view unclipped", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
  });
  const page = await context.newPage();
  const release = await holdImages(page, "**/_astro/*.{avif,webp}");
  try {
    await page.goto("/paintings/night-reeds", {
      waitUntil: "domcontentloaded",
    });
    const photo = page.locator("#photo-wrap");
    await expect(photo).toBeVisible();
    const before = await photo.boundingBox();
    expect(before?.width ?? 0).toBeGreaterThan(200);
    expect(before?.height ?? 0).toBeGreaterThan(200);
    release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await expect
      .poll(() =>
        photo
          .locator("picture img")
          .evaluate(
            (img) =>
              img instanceof HTMLImageElement &&
              img.complete &&
              img.naturalWidth > 0,
          ),
      )
      .toBe(true);
    const after = await photo.boundingBox();
    expect(
      Math.abs((after?.width ?? 0) - (before?.width ?? 0)),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs((after?.height ?? 0) - (before?.height ?? 0)),
    ).toBeLessThanOrEqual(1);
    await page.locator("#room-toggle").click();
    await expect(page.locator("#room-view")).toBeVisible();
    const bgMaxHeight = await page
      .locator(".room-bg")
      .evaluate((el) => getComputedStyle(el).maxHeight);
    expect(bgMaxHeight).toBe("none");
  } finally {
    release();
    await context.close();
  }
});
