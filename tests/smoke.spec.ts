import { expect, test } from "@playwright/test";

/**
 * Smoke tests for past regressions and API validation that needs no secrets.
 * Delivery with live secrets is checked manually.
 *
 * wrangler pages dev loads .env automatically, so a local run may have real
 * secrets. Don't add tests that deliver anything (commits, emails, push);
 * stick to validation and read-only paths.
 */

test("reduced motion stops the drift and button movement but keeps page fades", async ({
  page,
}) => {
  await page.goto("/");
  const backdrop = page.locator("svg#background");
  await expect(backdrop).not.toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(backdrop).toHaveCSS("animation-name", "none");
  const cta = page.locator(".nav-cta");
  await cta.hover();
  await expect(cta).toHaveCSS("transform", "none");
  // The swap event starts a scripted fade on #main. Web Animations aren't
  // disabled by the reduced-motion rule that covers pseudo-element keyframes,
  // so this checks them separately.
  const running = await page.evaluate(() => {
    document.dispatchEvent(new Event("astro:after-swap"));
    const main = document.getElementById("main");
    return main === null ? 0 : main.getAnimations().length;
  });
  expect(running).toBeGreaterThanOrEqual(1);
});

test("the form arrives folded and Interested opens it with Name focused", async ({
  page,
}) => {
  const response = await page.goto("/paintings/night-reeds");
  const html = await response?.text();
  expect(html).toMatch(/<form id="inquiry-form"[^>]*\shidden/);
  expect(html).not.toMatch(/<button[^>]*id="inquiry-reveal"[^>]*\shidden/);
  await expect(page.locator("#admin-bar")).toBeHidden();
  await expect(page.getByRole("button", { name: "Interested?" })).toBeVisible();
  await expect(page.locator("#inquiry-form")).toBeHidden();
  await page.getByRole("button", { name: "Interested?" }).click();
  await expect(page.locator("#inquiry-form")).toBeVisible();
  await expect(page.getByRole("button", { name: "Interested?" })).toBeHidden();
  await expect(page.locator('#inquiry-form input[name="name"]')).toBeFocused();
});

test("without JS, explain how to send and never put personal details in the URL", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const [path, message] of [
    ["/paintings/night-reeds", "enable JavaScript"],
    ["/fr/paintings/night-reeds#inquiry-form", "activez JavaScript"],
  ] as const) {
    await page.goto(path);
    // Playwright's text selector skips noscript content.
    const notice = page.locator(".info noscript p");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(message, { useInnerText: true });
    await expect(page.locator("#inquiry-reveal")).toBeHidden();
    const form = page.locator("#inquiry-form");
    await expect(form).toBeHidden();
    await expect(form).toHaveAttribute("method", "post");
    await expect(form).toHaveAttribute("action", "/api/inquiries");
  }
  await context.close();
});

test("notify buttons open the signup modal", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#notify-dialog")).toBeHidden();
  // The nav and hero buttons open a modal without scrolling the page.
  for (const opener of ["#notify-nav", "#notify-hero"]) {
    await page.locator(opener).click();
    await expect(page.locator("#notify-dialog")).toBeVisible();
    await expect(page.locator("#notify-email-form")).toBeVisible();
    await page.locator("#notify-close").click();
    await expect(page.locator("#notify-dialog")).toBeHidden();
  }
  // The same modal opens from a painting page, since it belongs to the nav.
  await page.goto("/paintings/night-reeds");
  await page.locator("#notify-nav").click();
  await expect(page.locator("#notify-dialog")).toBeVisible();
  await expect(page.locator("#notify-email-form")).toBeVisible();
});

test("invalid signup stays local and the error clears", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.locator("#notify-nav").click();
  // This address passes the browser's email check but fails ours.
  let submitted = false;
  await page.route("**/api/collectors", (route) => {
    submitted = true;
    return route.abort();
  });
  await page.locator("#notify-email").fill("missing@tld");
  await page.locator("#notify-email-form button[type=submit]").click();
  const hint = page.locator("#notify-status");
  await expect(hint).toContainText("doesn't look right");
  await expect(hint).toBeVisible();
  await page.clock.fastForward(5000);
  await expect(hint).toBeEmpty();
  expect(submitted).toBe(false);
});

test("signup status can be selected and copied without dismissing the dialog", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/api/collectors", (route) =>
    route.fulfill({ json: { devConfirmUrl: "/confirm" } }),
  );
  await page.goto("/");
  await page.locator("#notify-nav").click();
  const dialog = page.locator("#notify-dialog");
  await expect(dialog).toBeVisible();
  // Wait for the form to be wired before submitting so it can't race the result.
  const hint = page.locator("#notify-status");
  await expect(dialog).toHaveAttribute("data-ready", "");
  await page.locator("#notify-email").fill("reader@local.test");
  await page.locator("#notify-email-form button[type=submit]").click();
  const words = "open the confirm page";
  await expect(hint).toContainText(words);
  // Drag-select from the text out past the card edge. The click that ends on
  // the dialog itself should not dismiss it. Measure once the status row
  // has finished unfolding, or the drag can start on the card's empty edge.
  await hint.evaluate((el) =>
    Promise.all(
      (el.parentElement ?? el)
        .getAnimations({ subtree: true })
        .map((a) => a.finished),
    ),
  );
  const box = await hint.boundingBox();
  expect(box).not.toBe(null);
  if (box !== null) {
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(6, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  // Click the status line, not the link inside it. Clicking the link would
  // follow it instead of copying.
  await hint.dispatchEvent("click");
  await expect(page.locator("#notify-toast")).toContainText("Copied.");
  const pasted = await page.evaluate(() => navigator.clipboard.readText());
  expect(pasted).toContain(words);
  // A plain backdrop click still dismisses it, like the × button.
  await page.mouse.click(6, 6);
  await expect(dialog).toBeHidden();
});

test("inquiry honeypot is accepted without delivery", async ({ request }) => {
  const res = await request.post("/api/inquiries", {
    data: {
      paintingTitle: "Test",
      priceCents: 100,
      name: "Bot",
      email: "bot@example.com",
      message: "spam",
      website: "http://spam.example",
    },
  });
  expect(res.ok()).toBeTruthy();
  expect((await res.json()).ok).toBe(true);
});

test("inquiry validation rejects a bad email", async ({ request }) => {
  const res = await request.post("/api/inquiries", {
    data: {
      paintingTitle: "Night Reeds",
      priceCents: 14000,
      name: "Buyer",
      email: "not-an-email",
      message: "Hi",
      website: "",
    },
  });
  expect(res.status()).toBe(400);
});

test("admin explains itself gracefully without a publishing backend", async ({
  page,
}) => {
  await page.goto("/admin");
  const rows = page.locator('#edit-list a.row-title[href^="/paintings/"]');
  await expect(rows.first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#collection-refresh")).toBeHidden();
  await expect(page.locator("#collection-dev")).toContainText(
    "Development only",
  );
  // A normal load shows no toast.
  await expect(page.locator("#admin-status")).toBeHidden();
});

test("asked-for contrast inks the quiet text", async ({ browser }) => {
  // With prefers-contrast: more, secondary painting text uses full ink
  // instead of the muted tone.
  const context = await browser.newContext({ contrast: "more" });
  const page = await context.newPage();
  await page.goto("/paintings/first-thaw");
  const meta = page.locator(".art-meta").first();
  await expect(meta).toBeVisible();
  await expect
    .poll(async () => meta.evaluate((el) => getComputedStyle(el).color), {
      timeout: 5000,
    })
    .toBe("rgb(35, 32, 27)");
  await context.close();
});

test("public header becomes a bar only once the page scrolls", async ({
  page,
}) => {
  await page.goto("/");
  const header = page.locator(".site-header");
  // Clear over the top of the page.
  await expect(header).not.toHaveAttribute("data-scrolled");
  // Partway through the first 80px the bar fills with the scroll in both directions.
  for (const [top, expected] of [
    [40, 0.5],
    [600, 1],
    [20, 0.25],
  ] as const) {
    await page.evaluate(
      (y) => window.scrollTo({ top: y, behavior: "instant" }),
      top,
    );
    await expect
      .poll(() =>
        header.evaluate((el) => Number(el.style.getPropertyValue("--bar"))),
      )
      .toBeCloseTo(expected);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(header).not.toHaveAttribute("data-scrolled");
});

test("the footer's Credits page carries every licence in full", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator(".site-footer")
    .getByRole("link", { name: "Credits" })
    .click();
  await expect(page).toHaveURL(/\/credits/);
  for (const name of ["three.js", "<model-viewer>", "Fraunces", "Caveat"])
    await expect(page.getByRole("heading", { name })).toBeVisible();
  const three = page.locator("li", { hasText: "three.js" }).first();
  await three.getByText("MIT", { exact: true }).click();
  await expect(three.locator("pre")).toContainText(
    "Permission is hereby granted",
  );
  await expect(page.locator("pre", { hasText: "Apache License" })).toHaveCount(
    1,
  );
  await expect(
    page.locator("pre", { hasText: "Open Font License" }),
  ).toHaveCount(2);
});
