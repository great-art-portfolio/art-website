import { expect, test } from "@playwright/test";
import { de } from "../src/i18n/de";
import { stubPreviewRenderer } from "./painting-fixtures";

/** The site in other languages: each page has a copy per switched-on
 * language, search engines are told about every copy, visitors can switch,
 * and a browser in one of her languages is offered it once. */

test("translated homepages link to local paintings and fit a narrow phone", async ({
  page,
}) => {
  await page.goto("/fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("h1")).toContainText("Des tableaux originaux");
  await expect(
    page.locator(".site-nav a[href='/fr#collection']"),
  ).toBeVisible();
  const alternates = page.locator("link[rel=alternate][hreflang]");
  expect(await alternates.count()).toBeGreaterThan(2);
  await expect(
    page.locator("link[rel=alternate][hreflang=x-default]"),
  ).toHaveAttribute("href", "https://barbart.ca/");
  // Cards link to the French painting pages.
  const card = page.locator("#gallery-static a.card").first();
  await expect(card).toHaveAttribute("href", /^\/fr\/paintings\//);

  // The long German headline used to widen the whole grid past the screen.
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/de");
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("the language menu goes to the same painting in another language", async ({
  page,
}) => {
  await page.goto("/paintings/prairie-moon");
  const picker = page.locator(".lang-pick");
  await expect(page.locator("#lang-offer")).toBeHidden();
  await picker.locator("summary").click();
  await expect(picker).toHaveAttribute("open", "");
  await page.locator("h1").click();
  await expect(picker).not.toHaveAttribute("open", "");
  await picker.locator("summary").click();
  await page.keyboard.press("Escape");
  await expect(picker).not.toHaveAttribute("open", "");
  await expect(picker.locator("summary")).toContainText("English");
  await expect(picker.getByRole("link", { name: "日本語" })).toBeHidden();
  await picker.locator("summary").click();
  await expect(picker.locator("a[aria-current]")).toHaveText("English");
  await picker.getByRole("link", { name: "日本語" }).click();
  await expect(page).toHaveURL(/\/ja\/paintings\/prairie-moon$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
});

test("a French privacy question stays separate from the next inquiry with its English painting title", async ({
  browser,
}) => {
  // Keep WebKit on the mocked inquiry endpoint after the language reloads.
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.setViewportSize({ width: 390, height: 844 });
  await stubPreviewRenderer(page);
  const notes: Record<string, unknown>[] = [];
  await page.route("**/api/inquiries", async (route) => {
    notes.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto("/fr/privacy");
  const privacy = page.locator("main");
  await expect(privacy.getByRole("heading", { level: 1 })).toHaveText(
    "Confidentialité",
  );
  await expect(privacy).toContainText("Resend");
  await expect(privacy).toContainText("États-Unis");
  await expect(privacy).not.toContainText("PIPA");
  await expect(privacy.locator('a[href^="mailto:"]')).toHaveCount(0);
  const contact = privacy.getByRole("link");
  await expect(contact).toHaveAttribute(
    "href",
    /^\/fr\/paintings\/[^/]+#inquiry-form$/,
  );
  await contact.click();
  const form = page.locator("#inquiry-form");
  await expect(form.getByRole("heading")).toHaveText("Confidentialité");
  // Switch using the suggested language, then switch back with the menu.
  await page.locator("#lang-offer-go").click();
  await expect(form.getByRole("heading")).toHaveText("Privacy");
  await page.locator(".lang-pick summary").click();
  await page.locator(".lang-pick [data-lang=fr]").click();
  await expect(form.getByRole("heading")).toHaveText("Confidentialité");
  await expect(form.locator('input[name="name"]')).toBeInViewport();
  await expect(form.locator(".ship-note")).toHaveCount(0);
  await expect(form.locator("textarea")).not.toHaveAttribute("placeholder");
  const submit = async () => {
    await form.locator('[name="name"]').fill("Camille");
    await form.locator('[name="email"]').fill("camille@resend.dev");
    await form.locator("textarea").fill("Bonjour");
    await form.locator('button[type="submit"]').click();
    await expect(form.locator("#inquiry-status")).toContainText("Merci");
  };
  await submit();
  expect(notes[0]).toMatchObject({
    topic: "privacy",
    locale: "fr",
    message: "Bonjour",
  });
  for (const field of ["slug", "paintingTitle", "priceCents"]) {
    expect(notes[0]).not.toHaveProperty(field);
  }

  // A page swap reuses the script. The next form must be about the artwork.
  await page.locator(".crumbs > a").click();
  await page.locator('a.card[href="/fr/paintings/prairie-moon"]').click();
  await expect(page.locator("h1")).toHaveText("Lune des prairies");
  await expect(page.locator(".machine-note")).toBeVisible();
  await expect(page.locator(".art-meta")).toContainText("cm (36 × 36");
  await page.getByRole("button", { name: "Ça vous intéresse ?" }).click();
  await submit();
  expect(notes[1]).toMatchObject({
    slug: "prairie-moon",
    paintingTitle: "Prairie Moon",
    locale: "fr",
    priceCents: 65000,
  });
  expect(notes[1]?.["topic"]).not.toBe("privacy");
  await page.close();
});

test.describe("a Spanish-speaking browser", () => {
  test.use({ locale: "es-MX" });

  test("is offered Spanish once, and No thanks sticks", async ({ page }) => {
    await page.goto("/es");
    await expect(page.locator("#lang-offer")).toBeHidden();
    await page.goto("/");
    const offer = page.locator("#lang-offer");
    await expect(offer).toBeVisible();
    await expect(page.locator("#lang-offer-go")).toHaveText(
      "Leer este sitio en español →",
    );
    await expect(page.locator("#lang-offer-go")).toHaveAttribute("href", "/es");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".footer-lang summary").click();
    await expect(page.locator(".footer-lang details")).toHaveAttribute(
      "open",
      "",
    );
    await page.keyboard.press("Escape");
    await page.locator("#lang-offer-no").click();
    await expect(offer).toBeHidden();
    await page.reload();
    await expect(page.locator("#lang-offer")).toBeHidden();
  });
});

test.describe("slow signup startup", () => {
  test.use({ serviceWorkers: "block" });

  test("signup opens while the new language loads and keeps the typed email", async ({
    page,
  }) => {
    await page.goto("/");
    // Language links replace the document. Hold the new page's modules so
    // a fast click cannot accidentally run after the signup handlers load.
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/_astro/*.js", async (route) => {
      await pending;
      await route.continue();
    });
    const dialog = page.locator("#notify-dialog");
    const input = page.locator("#notify-email");
    const join = page.locator("#notify-email-form button[type=submit]");
    const leave = page.locator("#notify-email-leave");
    try {
      await page.locator(".lang-pick summary").click();
      await page
        .locator('.lang-pick a[lang="de"]')
        .click({ noWaitAfter: true });
      await page.waitForURL("**/de", { waitUntil: "commit" });
      await page.locator("#notify-nav").click();
      await expect(dialog).toBeVisible();
      await expect(page.locator("#notify-dialog-title")).toHaveText(
        de.notify.title,
      );
      await expect(join).toBeDisabled();
      await expect(leave).toBeDisabled();
      await page.locator("#notify-close").click();
      await page.locator("#notify-hero").click();
      await expect(dialog).toBeVisible();
      await input.fill("a@b");
      await input.press("Enter");
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/\/de$/);
    } finally {
      release();
    }
    await expect(join).toBeEnabled();
    await expect(leave).toBeEnabled();
    await expect(input).toHaveValue("a@b");
    await expect(input).toBeFocused();
    await join.click();
    await expect(page.locator("#notify-status")).toHaveText(
      de.notifyClient.badEmail,
    );
  });
});

test("the English-only offline page offers no other languages", async ({
  page,
}) => {
  await page.goto("/offline");
  await expect(page.locator(".lang-pick")).toHaveCount(0);
  await expect(page.locator("#lang-offer")).toHaveCount(0);
});
