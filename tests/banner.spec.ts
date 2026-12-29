import { expect, test } from "@playwright/test";
import { todayKey } from "../src/lib/painting-edit";

test.use({ serviceWorkers: "block" });

/**
 * Banner lifecycle e2e. The commit POST is intercepted and its payload
 * asserted, so these tests don't publish a real banner.
 */

const flags = {
  stripe: false,
  shippo: false,
  socialPost: false,
  email: false,
  push: false,
};

function studioDate(offsetDays: number): string {
  const d = new Date(todayKey() + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

test("studio banner form offers lifetimes and saves with an expiry", async ({
  page,
}) => {
  let posted: {
    message: string;
    files: Array<{ path: string; contentBase64: string }>;
  } | null = null;
  // Read through the closure. Assigning the untyped body inside the route
  // would narrow direct reads to `never`.
  const sent = (): typeof posted => posted;
  await page.route("**/api/commit*", async (route) => {
    if (route.request().method() === "POST") {
      posted = route.request().postDataJSON() as typeof posted;
      await route.fulfill({ json: { ok: true, commit: "test" }, status: 201 });
    } else {
      await route.fulfill({ json: { announcement: "" } });
    }
  });
  await page.route("**/api/status", async (route) => {
    await route.fulfill({ json: flags });
  });

  await page.clock.setFixedTime(new Date("2027-02-01T05:59:59Z"));
  await page.goto("/admin/banner");
  await expect(page.locator("#f-announce")).toBeVisible();
  await expect(page.locator("#announce-meta")).toContainText("No banner", {
    timeout: 15_000,
  });
  // With no banner, there is nothing to remove.
  await expect(page.locator("#announce-clear")).toBeHidden();

  await expect(page.locator("#f-duration")).toHaveValue("7");
  const field = page.locator("#f-announce");
  const preview = page.locator("#banner-preview");
  await expect(field).toBeVisible();
  await expect(preview).toBeHidden();
  // Typing shows the note with the text updating live.
  await field.fill("Lilac Festival this Sunday!");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveText("Lilac Festival this Sunday!");
  await page.locator("#f-duration").selectOption("3");
  // Returning the next morning should show the day that will be committed.
  const last = page.locator("#f-end");
  await expect(last).toHaveValue("2027-02-02");
  await page.clock.setFixedTime(new Date("2027-02-01T06:00:00Z"));
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(last).toHaveValue("2027-02-03");
  await page.locator("#announce-save").click();
  await expect(page.locator("#admin-status")).toContainText("Banner updated");

  expect(sent()?.files).toHaveLength(1);
  expect(sent()?.files[0]?.path).toBe("src/content/announcement.txt");
  const body = Buffer.from(
    sent()?.files[0]?.contentBase64 ?? "",
    "base64",
  ).toString("utf8");
  expect(body).toBe("expires: 2027-02-03\nLilac Festival this Sunday!");
  // Once saved, that exact date stays put as the status moves on.
  await page.clock.setFixedTime(new Date("2027-02-04T06:00:00Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(last).toHaveValue("2027-02-03");
  await expect(page.locator("#announce-meta")).toContainText("Ended");
});

test("empty update is refused, Remove clears the file", async ({ page }) => {
  let posted: { files: Array<{ path: string; contentBase64: string }> } | null =
    null;
  // Read through the closure. Assigning the untyped body inside the route
  // would narrow direct reads to `never`.
  const sent = (): typeof posted => posted;
  await page.route("**/api/commit*", async (route) => {
    if (route.request().method() === "POST") {
      posted = route.request().postDataJSON() as typeof posted;
      await route.fulfill({ json: { ok: true, commit: "test" }, status: 201 });
    } else {
      await route.fulfill({
        json: { announcement: `expires: ${studioDate(7)}\nOld news` },
      });
    }
  });
  await page.route("**/api/status", async (route) => {
    await route.fulfill({ json: flags });
  });

  await page.goto("/admin/banner");
  await expect(page.locator("#announce-meta")).toContainText("Showing now", {
    timeout: 15_000,
  });
  await page.locator("#f-announce").fill("");
  // An empty update is refused and nothing is committed.
  await page.locator("#announce-save").click();
  await expect(page.locator("#admin-status")).toContainText(
    "Write the announcement first",
  );
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator("#admin-status")).toBeInViewport();
  expect(sent()).toBe(null);
  await expect(page.locator("#announce-clear")).toBeVisible();
  // Remove sends the same empty commit with its own status text.
  await page.locator("#announce-clear").click();
  await expect(page.locator("#admin-status")).toContainText("Banner cleared.");
  await expect(page.locator("#announce-clear")).toBeHidden();
  await expect(page.locator("#f-announce")).toHaveValue("");
  const body = Buffer.from(
    sent()?.files[0]?.contentBase64 ?? "",
    "base64",
  ).toString("utf8");
  expect(body).toBe("");
});

test("dev without a backend keeps a banner preview for this browser", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const note =
    "I’ll be at the Calgary Farmers’ Market this Saturday and Sunday from 10 am to 4 pm. " +
    "You can find me in the big tent near the food court, next to the entrance. " +
    "Come say hello and see my latest paintings from the Bow River valley. " +
    "I’ll have a few smaller pieces with me too!";
  await page.route("**/api/commit*", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        json: { error: "GitHub publishing is not configured" },
        status: 400,
      });
    } else {
      await route.fulfill({ json: { announcement: "" } });
    }
  });
  await page.route("**/api/status", async (route) => {
    await route.fulfill({ json: flags });
  });

  await page.goto("/admin/banner");
  await expect(page.locator("#announce-meta")).toContainText("No banner", {
    timeout: 15_000,
  });
  await page.locator("#f-announce").fill(note);
  await page.locator("#announce-save").click();
  // With no backend the text is stored in this browser, and the homepage
  // shows it above the collection like the real banner.
  await expect(page.locator("#admin-status")).toContainText("preview kept");
  await page.goto("/");
  await expect(page.locator(".announce")).toHaveText(note);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  // Even a full-length note must leave the painting's caption and heart clear.
  const bannerBox = await page.locator(".announce").boundingBox();
  const caption = await page.locator(".feature .caption").boundingBox();
  if (!bannerBox || !caption) throw new Error("Missing note or caption");
  expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(caption.y);
  await page.locator(".feature .heart").click({ trial: true });
});

test("editing the wording preserves both dates and a preset counts from the chosen first day", async ({
  page,
}) => {
  const bodies: string[] = [];
  const original = "starts: 2099-02-01\nexpires: 2099-03-11\nOld title";
  const path = "src/content/announcement.txt";
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/status", (route) => route.fulfill({ json: flags }));
  await page.route("**/api/commit*", async (route) => {
    if (route.request().method() === "POST") {
      const { files, expected } = route.request().postDataJSON() as {
        files: { contentBase64: string }[];
        expected: Record<string, string>;
      };
      expect(expected[path]).toBe(bodies.at(-1) ?? original);
      if (bodies.length === 3)
        return route.fulfill({
          status: 409,
          json: { error: "The banner changed since you opened it." },
        });
      bodies.push(
        Buffer.from(files[0]?.contentBase64 ?? "", "base64").toString("utf8"),
      );
      await route.fulfill({ json: { ok: true, commit: "test" }, status: 201 });
    } else {
      await pending;
      await route.fulfill({ json: { announcement: original } });
    }
  });
  await page.goto("/admin/banner");
  const first = page.locator("#f-start");
  const last = page.locator("#f-end");
  const duration = page.locator("#f-duration");
  const save = page.locator("#announce-save");
  try {
    await expect(page.locator("#f-announce")).not.toBeEditable();
    await expect(first).toBeDisabled();
    await expect(save).toBeDisabled();
  } finally {
    release();
  }
  await expect(first).toHaveValue("2099-02-01");
  await expect(last).toHaveValue("2099-03-11");
  await expect(duration).toHaveValue("custom");
  await page.locator("#f-announce").fill("Winter show");
  await save.click();
  await expect(page.locator("#admin-status")).toContainText("Banner scheduled");
  expect(bodies).toEqual([
    "starts: 2099-02-01\nexpires: 2099-03-11\nWinter show",
  ]);
  await duration.selectOption("7");
  await expect(last).toHaveValue("2099-02-07");
  await first.fill("2099-02-10");
  await expect(last).toHaveValue("2099-02-16");
  await last.fill("2099-02-09");
  await expect(duration).toHaveValue("custom");
  await save.click();
  await expect(page.locator("#admin-status")).toContainText(
    "before the first day",
  );
  expect(bodies).toHaveLength(1);
  await last.fill("2099-02-10");
  await save.click();
  await expect(page.locator("#announce-meta")).toContainText("only");
  expect(bodies[1]).toBe(
    "starts: 2099-02-10\nexpires: 2099-02-10\nWinter show",
  );
  await duration.selectOption("");
  await expect(last).toHaveValue("");
  await save.click();
  await expect(page.locator("#announce-meta")).toContainText("no end date");
  expect(bodies[2]).toBe("starts: 2099-02-10\nWinter show");
  await page.locator("#announce-clear").click();
  await expect(page.locator("#admin-status")).toContainText("banner changed");
  await expect(page.locator("#f-announce")).toHaveValue("Winter show");
  await expect(first).toHaveValue("2099-02-10");
});

test("a tab left open shows the whole scheduled range by Calgary time", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2027-02-01T05:59:59Z"));
  await page.addInitScript(() =>
    localStorage.setItem(
      "studio-banner-preview-v1",
      JSON.stringify({
        text: "Winter show",
        starts: "2027-02-01",
        expires: "2027-02-07",
      }),
    ),
  );
  await page.goto("/");
  const note = page.locator(".announce");
  await expect(note).toHaveText("Winter show");
  await expect(note).toBeHidden();
  for (const time of [
    "2027-02-01T06:00:00Z",
    "2027-02-08T05:59:59Z",
    "2027-02-08T06:00:00Z",
  ]) {
    await page.clock.setFixedTime(new Date(time));
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(note).toBeVisible({
      visible: time !== "2027-02-08T06:00:00Z",
    });
  }
});
