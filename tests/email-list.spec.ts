import { expect, test, type Route } from "@playwright/test";

/**
 * Email-list behavior without a Resend key includes setup errors, forged
 * links, and page copy. The Resend round trip is covered by unit tests with a
 * stubbed fetch.
 */

// Keep WebKit requests on the test routes, including after a navigation.
test.use({ serviceWorkers: "block" });

test("keyless joins fail loudly, or round-trip the dev mock", async ({
  request,
}) => {
  const email = `e2e-${Date.now()}@local.test`;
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
  await page.goto("/email/confirmed");
  await expect(page.locator("#email-token-say")).toContainText(
    "needs its link",
  );
  await page.goto("/email/goodbye");
  await expect(page.locator("#email-token-say")).toContainText(
    "needs its link",
  );
  await page.goto(
    "/email/confirmed?email=a%40local.test&token=forged-token-here",
  );
  await expect(page.locator("#email-token-say")).toContainText("didn't work");
});

test("Back and Reload never repeat a confirmation or a goodbye", async ({
  page,
}) => {
  const actions: string[] = [];
  await page.route("**/api/collectors", (route) => {
    actions.push(route.request().postDataJSON().action);
    return route.fulfill({ json: { ok: true } });
  });
  const say = page.locator("#email-token-say");
  for (const path of ["confirmed", "goodbye"]) {
    await page.goto(
      "/email/" + path + "?email=visitor%40local.test&token=local",
    );
    await expect(say).toContainText(
      path === "confirmed" ? "on the list" : "been removed",
    );
    await expect(page).toHaveURL("/email/" + path);
    await page.locator("#main a").click();
    await expect(page).toHaveURL("/");
    if (path === "confirmed") {
      await page.locator("#notify-nav").click();
      await page.locator("#notify-email").fill("visitor@local.test");
      await page.locator("#notify-email-leave").click();
      await expect(page.locator("#notify-status")).toContainText(
        "off the list",
      );
      await page.locator("#notify-close").click();
    }
    await page.goBack();
    await expect(say).toContainText("doesn’t change");
    await page.reload();
    await expect(say).toContainText("doesn’t change");
  }
  expect(actions).toEqual(["confirm", "unsubscribe", "unsubscribe"]);
});

test("a failed email action offers a retry without claiming success", async ({
  page,
  browserName,
}) => {
  const forwarded: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/redirect-target"))
      forwarded.push(request.method());
  });
  await page.route("**/api/collectors", (route) => {
    if (route.request().postDataJSON().action === "confirm")
      return route.fulfill({ status: 500, json: { error: "Try again" } });
    // Playwright's WebKit cannot fulfill redirects. Exercise a dropped connection there.
    if (browserName === "webkit") return route.abort("internetdisconnected");
    return route.fulfill({
      status: 307,
      headers: { location: "/redirect-target" },
    });
  });
  for (const path of ["confirmed", "goodbye"]) {
    await page.goto(
      "/email/" + path + "?email=visitor%40local.test&token=local",
    );
    await expect(page.locator("#email-token-say")).toContainText(
      "Open the link in your email again",
    );
    await expect(page).toHaveTitle(/New-painting alerts/);
  }
  // The address and emailed token belong only at the original endpoint.
  expect(forwarded).toEqual([]);
});

test("a signup dialog opened offline can join or leave after reconnecting", async ({
  page,
  context,
}) => {
  const tokens: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.turnstile = {
        render(selector, options) { options.callback("fresh"); return "test"; },
        reset() {}
      }`,
    }),
  );
  await page.route("**/api/collectors", (route) => {
    tokens.push(route.request().postDataJSON().turnstileToken);
    return route.fulfill({ json: { ok: true, emailed: true } });
  });
  for (const button of [
    "#notify-email-form button[type=submit]",
    "#notify-email-leave",
  ]) {
    await page.goto("/");
    await expect(page.locator("#notify-dialog")).toHaveAttribute(
      "data-ready",
      "",
    );
    // Disconnect the whole page. A first-time visitor doesn't have any
    // lazy modules cached either, and WebKit remembers a failed import.
    await context.setOffline(true);
    const interrupted = page.waitForEvent(
      "requestfailed",
      (r) => r.url().endsWith("/api/status") || r.resourceType() === "script",
    );
    await page.locator("#notify-nav").click();
    await interrupted;
    await page.locator("#notify-email").fill("visitor@local.test");
    await page.route("**/api/status", (route) =>
      route.fulfill({ json: { turnstileSiteKey: "local" } }),
    );
    await context.setOffline(false);
    await page.locator(button).click();
    await expect(page.locator("#notify-status")).toContainText(
      /Check your inbox|off the list/,
    );
    await page.unroute("**/api/status");
  }
  expect(errors).toEqual([]);
  expect(tokens).toEqual(["fresh", "fresh"]);
});

test("the list answers for the address submitted, including when leaving", async ({
  page,
}) => {
  await page.clock.install();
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
    await expect.poll(() => pending.length).toBe(1);
    // A slow reply must not leave a locked form with no explanation.
    await page.clock.fastForward(5500);
    await expect(page.locator("#notify-status-wrap")).toHaveClass(/\bopen\b/);
    await expect(hint).toHaveText(i === 0 ? "Joining…" : "Leaving…");
    await expect(email).not.toBeEditable();
    await pending
      .shift()
      ?.fulfill(
        i === 0
          ? { json: { ok: false } }
          : { contentType: "text/html", body: "<html>Sign in</html>" },
      );
    await expect(hint).toContainText("didn't work");
    await expect(email).toHaveValue("visitor@local.test");
    await page.locator(button).click();
    await expect.poll(() => pending.length).toBe(1);
    await pending.shift()?.fulfill({ json: { ok: true, emailed: true } });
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
          "http://127.0.0.1:4331/email/confirmed?email=t%40local.test&token=t",
      }),
    }),
  );
  await page.goto("/");
  await page.locator("#notify-nav").click();
  await page.locator("#notify-email").fill("t@local.test");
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
