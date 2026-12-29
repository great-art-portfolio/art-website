import { expect, test, type Page } from "@playwright/test";

/**
 * Buy box on painting pages. /api/status and /api/checkout are routed, so
 * nothing reaches Stripe; the real flow is checked by hand in test mode.
 */

test.use({ serviceWorkers: "block" });

async function stripeStatus(page: Page, on: boolean): Promise<void> {
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: {
        stripe: on,
        shippo: false,
        socialPost: false,
        turnstileSiteKey: "",
        email: false,
        push: false,
      },
    }),
  );
}

test("when checkout is off, Interested opens the inquiry form and focuses Name", async ({
  page,
}) => {
  await stripeStatus(page, false);
  const response = await page.goto("/paintings/night-reeds");
  await expect(page.locator("#buy-box")).toBeHidden();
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
  const sent: string[] = [];
  await page.route("**/api/inquiries", (route) => {
    sent.push(route.request().postDataJSON().message);
    return route.fulfill({ status: 201, json: { ok: true } });
  });
  const form = page.locator("#inquiry-form");
  await form.locator('[name="name"]').fill("Buyer");
  await form.locator('[name="email"]').fill("delivered@resend.dev");
  const message = form.locator("textarea");
  const send = form.locator('button[type="submit"]');
  const limit = "A".repeat(1999) + "🌊";
  await message.fill(limit + " Please reserve it.");
  await send.click();
  await expect(message).toHaveValue(limit + " Please reserve it.");
  await expect(form.locator("#message-count")).toContainText("Please shorten");
  expect(sent).toHaveLength(0);
  await message.fill(limit);
  await send.click();
  await expect(form.locator("#message-count")).toHaveText("0 / 2000");
  expect(sent).toEqual([limit]);
});

test("early taps open the inquiry and queue one room preview while scripts load", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_astro/*.js", async (route) => {
    await held;
    await route.continue();
  });
  const room = page.locator("#room-toggle");
  const form = page.locator("#inquiry-form");
  const name = form.locator('[name="name"]');
  const send = form.locator("button[type=submit]");
  try {
    await page.goto("/paintings/night-reeds", { waitUntil: "commit" });
    await room.click();
    await expect(room).toHaveAttribute("aria-busy", "true");
    await page.locator("#inquiry-reveal").click();
    await expect(name).toBeFocused();
    await name.fill("Sam");
    await expect(send).toBeDisabled();
  } finally {
    release();
  }
  await expect(send).toBeEnabled();
  await expect(name).toHaveValue("Sam");
  await expect(page.locator("#room-options")).toBeVisible();
  await room.click();
  await expect(page.locator("#room-options")).toBeHidden();
});

test("buy sends the page's painting and opens Stripe", async ({ page }) => {
  await stripeStatus(page, true);
  let sent: unknown = null;
  await page.route("**/api/checkout", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { url: "/thanks?painting=night-reeds" } });
  });
  await page.goto("/paintings/night-reeds");
  const buy = page.getByRole("button", { name: "Buy now · $140 CAD" });
  await expect(buy).toBeVisible();
  await expect(page.locator("#buy-box")).toContainText("e-transfer");
  await expect(
    page.getByRole("button", { name: "Ask a question" }),
  ).toBeVisible();
  await buy.click();
  await page.waitForURL(/\/thanks/);
  expect(sent).toEqual({
    slug: "night-reeds",
    labelPath: "/q/0be21ccea069524d",
    title: "Night Reeds",
    priceCents: 14000,
  });
  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible();
  await page.locator(".lang-pick summary").click();
  await page.locator('.lang-pick a[data-lang="fr"]').click();
  await expect(page).toHaveURL(/\/fr\/thanks$/);
  await expect(page.locator("main h1")).toContainText("Merci");
  await expect(page.locator("main .back")).toHaveAttribute("href", "/fr");
});

test("a late checkout cannot redirect the next painting, which can still report a refusal", async ({
  page,
}) => {
  await stripeStatus(page, true);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/checkout", async (route) => {
    if (route.request().postDataJSON().slug === "night-reeds") {
      await held;
      return route.fulfill({ json: { url: "/thanks?painting=night-reeds" } });
    }
    return route.fulfill({
      status: 409,
      json: { error: "Sorry, this painting has just sold." },
    });
  });
  await page.goto("/paintings/night-reeds");
  const response = page.waitForResponse("**/api/checkout");
  try {
    await Promise.all([
      page.waitForRequest("**/api/checkout"),
      page.locator("#buy-now").click(),
    ]);
    await page.locator("[data-neighbour=next]").click();
    await expect(page).toHaveURL(/\/paintings\/indigo-tide$/);
  } finally {
    release();
  }
  await (await response).finished();
  await page.locator("#buy-now").click();
  await expect(page.locator("#buy-status")).toHaveText(
    "Sorry, this painting has just sold.",
  );
  await expect(page.locator("#buy-now")).toBeEnabled();
  await expect(page).toHaveURL(/\/paintings\/indigo-tide$/);
});

test("a stalled check releases Send and a failed note follows only its painting", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/api/status", (route) =>
    route.fulfill({ json: { turnstileSiteKey: "local" } }),
  );
  let release = () => {};
  const hold = new Promise<void>((r) => {
    release = r;
  });
  await page.route("https://challenges.cloudflare.com/**", async (route) => {
    await hold;
    await route.abort();
  });
  let requests = 0;
  let answer = () => {};
  const waiting = new Promise<void>((r) => {
    answer = r;
  });
  await page.route("**/api/inquiries", async (route) => {
    requests++;
    if (requests === 2) await waiting;
    return route.fulfill(
      requests < 3
        ? { status: 403, json: { error: "Spam check failed" } }
        : { status: 201, json: { ok: true } },
    );
  });
  await page.goto("/paintings/first-thaw");
  await page.locator("#inquiry-reveal").click();
  const form = page.locator("#inquiry-form");
  const message = form.locator("textarea");
  const send = form.locator("button[type=submit]");
  const status = page.locator("#inquiry-status");
  await form.locator("[name=name]").fill("Buyer");
  await form.locator("[name=email]").fill("buyer@local.test");
  await message.fill("Can I see this painting?");
  await send.click();
  try {
    await expect(page.locator("#turnstile-script")).toBeAttached();
    await page.clock.fastForward(13000);
    await expect(status).toContainText("spam check didn’t load");
    await expect(send).toBeEnabled();
  } finally {
    release();
  }
  await send.click();
  await expect.poll(() => requests).toBe(2);
  await page.locator('.crumbs a[href="/"]').click();
  await expect(page.locator("#gallery-static")).toBeVisible();
  answer();
  await expect(page.locator("#outbox-result")).toContainText(
    "couldn’t be sent",
  );
  await page.goBack();
  await expect(message).toBeVisible();
  await expect(message).toHaveValue("Can I see this painting?");
  await expect(form.locator("[name=email]")).toHaveValue("buyer@local.test");
  await send.click();
  await expect(status).toContainText("sent to the artist");
  await expect(message).toHaveValue("");
});
