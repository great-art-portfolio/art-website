import { expect, test, type Route } from "@playwright/test";

/**
 * Email-list behavior without a Resend key includes setup errors, forged
 * links, and page copy. The Resend round trip is covered by unit tests with a
 * stubbed fetch.
 */

test("keyless joins fail loudly, or round-trip the dev mock", async ({
  request,
}) => {
  const email = `e2e-${Date.now()}@example.com`;
  // The dev mock (enabled only by local .dev.vars) handles joins. Without it a
  // keyless server has no list. The admin count shows which mode is active.
  const mode = await request.get("/api/collectors");
  if (mode.status() === 200) {
    // Mock round trip. Counts are compared relative to the starting value
    // because earlier dev rows may still exist.
    const before = (await mode.json()).total;
    const sub = await request.post("/api/collectors", { data: { email } });
    expect(sub.status()).toBe(201);
    const link = new URL((await sub.json()).devConfirmUrl);
    const confirmed = await request.post("/api/collectors", {
      data: {
        action: "confirm",
        email: link.searchParams.get("email"),
        token: link.searchParams.get("token"),
      },
    });
    expect(confirmed.status()).toBe(200);
    const joined = await request.get("/api/collectors");
    expect(await joined.json()).toEqual({ total: before + 1 });
    const left = await request.post("/api/collectors", {
      data: { action: "unsubscribe", email },
    });
    expect(left.status()).toBe(200);
    const empty = await request.get("/api/collectors");
    expect(await empty.json()).toEqual({ total: before });
    return;
  }
  const sub = await request.post("/api/collectors", { data: { email } });
  expect(sub.status()).toBe(500);
  const confirmed = await request.post("/api/collectors", {
    data: { action: "confirm", email, token: "x" },
  });
  expect(confirmed.status()).toBe(400);
  const left = await request.post("/api/collectors", {
    data: { action: "unsubscribe", email },
  });
  expect(left.status()).toBe(500);
});

test("confirmation and goodbye pages explain invalid or missing links", async ({
  page,
}) => {
  await page.goto(
    "/email/confirmed?email=a%40example.com&token=forged-token-here",
  );
  await expect(page.locator("#email-token-say")).toContainText("didn't work");
  await page.goto("/email/confirmed");
  await expect(page.locator("#email-token-say")).toContainText(
    "needs its link",
  );
  await page.goto("/email/goodbye");
  await expect(page.locator("#email-token-say")).toContainText(
    "needs its link",
  );
});

test("the list answers for the address submitted, including when leaving", async ({
  page,
}) => {
  const pending: Route[] = [];
  await page.route("**/api/collectors", (route) => {
    pending.push(route);
  });
  await page.goto("/");
  await page.locator("#notify-nav").click();
  const email = page.locator("#notify-email");
  const hint = page.locator("#notify-status");
  for (const [i, button] of [
    "#notify-email-form button[type=submit]",
    "#notify-email-leave",
  ].entries()) {
    await email.fill("visitor@local.test");
    await expect(hint).toBeEmpty();
    await page.locator(button).click();
    await expect.poll(() => pending.length).toBe(i + 1);
    await expect(email).not.toBeEditable();
    await pending[i]?.fulfill({ json: { ok: true, emailed: true } });
    await expect(hint).toContainText(
      i === 0 ? "Check your inbox" : "off the list",
    );
    await expect(email).toBeEditable();
    await expect(email).toHaveValue("");
  }
});

test("dev confirm link visits instead of copying", async ({ page }) => {
  await page.clock.install();
  // The mock handles the join, so the confirmation step is shown as a
  // link rather than text to copy.
  await page.route("**/api/collectors", async (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        emailed: true,
        devConfirmUrl:
          "http://127.0.0.1:4331/email/confirmed?email=t%40example.com&token=t",
      }),
    }),
  );
  await page.goto("/");
  await page.locator("#notify-nav").click();
  await page.locator("#notify-email").fill("t@example.com");
  await page.locator("#notify-email-form button[type=submit]").click();
  const link = page.locator("#notify-status a");
  await expect(link).toHaveText("open the confirm page");
  // Only the link, with no text before it.
  await expect(page.locator("#notify-status")).toHaveText(
    "open the confirm page",
  );
  // Status lines fade after five seconds, but the link has to stay.
  await page.clock.fastForward(5500);
  await expect(page.locator("#notify-status-wrap")).toHaveClass(/\bopen\b/);
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/email\/confirmed/);
});
