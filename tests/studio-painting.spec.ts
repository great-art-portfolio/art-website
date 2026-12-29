import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import {
  fillDraft,
  paintingFiles,
  stubPreviewRenderer,
} from "./painting-fixtures";

/**
 * Studio painting rooms. /admin/paintings/new (draft) and
 * /admin/paintings/[slug] (edit) render the buyer layout with in-place
 * editing, so the studio matches what buyers see.
 */

// Each room uses a fresh browser context. Share these tests across the
// existing workers so one worker isn't left running every upload and save.
test.describe.configure({ mode: "parallel" });
// Keep WebKit's photo and commit requests inside the studio route mocks.
test.use({ serviceWorkers: "block" });

test("new drafts start private and require details and a photo to publish", async ({
  page,
}) => {
  await page.goto("/admin/paintings/new");
  await expect(page.locator("#de-notify-email")).toBeVisible();
  await expect(page.locator("#de-notify-email")).not.toBeChecked();
  await expect(page.locator("#de-share")).toHaveCount(0);
  await expect(page.locator(".eyebrow")).toContainText("Draft");
  await expect(page.locator("#de-photo-empty")).toBeVisible();
  await expect(page.locator("#de-separate")).toBeHidden();
  // A capture attribute would prevent choosing an existing photo on phones.
  await expect(page.locator("#de-photo")).not.toHaveAttribute("capture");
  const when = page.locator("#de-publish-on");
  await expect(when).toHaveAttribute("type", "date");
  await expect(when).toHaveValue("");
  await expect(page.locator("#de-ar-waiting")).toBeVisible();
  await expect(page.locator("#de-alt-hint")).toBeVisible();
  await expect(page.locator("#inquiry-form")).toHaveCount(0);
  await expect(page.locator("#de-alt")).toHaveAttribute(
    "aria-describedby",
    "de-alt-hint",
  );
  await expect(page.locator("#de-save-draft")).toHaveText("Save draft");
  await expect(page.locator("#de-publish")).toHaveText("Publish painting");
  await expect(page.locator(".crumbs a")).toHaveAttribute("href", "/admin");
  await page.locator("#de-publish").click();
  await expect(page.locator("#de-status")).toContainText(
    "Title and a valid price are required.",
  );
  await page.locator("#de-title").fill("No Photo Yet");
  await page.locator("#de-price").fill("50");
  await page.locator("#de-publish").click();
  await expect(page.locator("#de-status")).toContainText(
    "Choose a photo first.",
  );
});

test("autosave drops expired backups and restores only edited fields", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-title")).toHaveValue("First Thaw");
  // Plant an older backup with a different title. The file says First Thaw,
  // so the file wins and the stale backup is discarded.
  const backupKey = await page.evaluate(() => {
    const main = document.getElementById("main");
    const key = `studio-autosave-v2|edit|${main?.dataset.mdPath}|`;
    window.localStorage.setItem(
      key,
      JSON.stringify({
        title: "Stale Title",
        savedAt: Date.now() - 25 * 3600 * 1000,
      }),
    );
    return key;
  });
  await page.reload();
  await expect(page.locator("#de-title")).toHaveValue("First Thaw");
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), backupKey))
    .toBeNull();
  // A caption edit and an intentional blank must survive a refresh without
  // bringing back a previous width or undoing a sale in a newer build.
  await page.locator("#de-desc").fill("Snow on water");
  await page.locator("#de-d").fill("");
  await expect
    .poll(() =>
      page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key) ?? "{}"),
        backupKey,
      ),
    )
    .toEqual({
      desc: "Snow on water",
      d: "",
      savedAt: expect.any(Number),
      original: { desc: expect.any(String), d: "1" },
    });
  // Don't wait for a second autosave tick before leaving the editor.
  await page.locator("#de-desc").fill("Snow on water at dawn");
  await page.reload();
  await expect(page.locator("#de-desc")).toHaveValue("Snow on water at dawn");
  await expect(page.locator("#de-d")).toHaveValue("");
  await expect(page.locator("#de-w")).toHaveValue("12");
  await page.locator("#de-desc").fill("Snow on water at sunset");
  await page.locator(".crumbs a").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-desc")).toHaveValue("Snow on water at sunset");
});

test("unsaved words follow a rename but not a new upload at the old path", async ({
  page,
}) => {
  const file = "src/content/paintings/1943x1967.md";
  let current = paintingFiles["1943x1967.md"]!;
  await stubPreviewRenderer(page);
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await page.route("**/api/commit*", (route) =>
    route.fulfill({ json: { content: current } }),
  );
  const room = "/admin/paintings/first-thaw";
  await page.goto(room);
  // A backup left by the old title-based editor.
  await page.evaluate((path) => {
    sessionStorage.setItem(
      `studio-autosave-v1|edit|original-title|${path}`,
      JSON.stringify({ savedAt: Date.now(), desc: "An earlier draft" }),
    );
  }, file);
  await page.reload();
  await expect(page.locator("#de-desc")).toHaveValue("An earlier draft");
  await page.locator("#de-desc").fill("A note to keep");
  // Simulate a new deployment with a changed title and then a reused file.
  let id = "";
  await page.route("**/admin/paintings/morning-thaw", async (route) => {
    const html = await (
      await route.fetch({ url: new URL(room, page.url()).href })
    ).text();
    await route.fulfill({
      contentType: "text/html",
      body: html
        .replaceAll("first-thaw", "morning-thaw")
        .replaceAll("First Thaw", "Morning Thaw")
        .replace(/data-upload-id(?:="")?/, `data-upload-id="${id}"`),
    });
  });
  current = current.replace("First Thaw", "Morning Thaw");
  await page.goto("/admin/paintings/morning-thaw");
  await expect(page.locator("#de-share")).toBeVisible();
  await expect(page.locator("#de-desc")).toHaveValue("A note to keep");
  id = "next-upload";
  current = current.replace(
    "draft: false",
    'draft: false\nuploadId: "next-upload"',
  );
  await page.reload();
  await expect(page.locator("#de-del")).toBeEnabled();
  await expect(page.locator("#de-desc")).not.toHaveValue("A note to keep");
});

// All tabs share the file and the real recovery storage. Keep unrelated
// WebGL startup and translation requests out of the save timing.
async function sharedPainting(context: BrowserContext) {
  const path = "src/content/paintings/1943x1967.md";
  const file = { content: paintingFiles["1943x1967.md"]!, writes: 0 };
  await context.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await stubPreviewRenderer(context);
  await context.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  await context.route("**/api/commit*", (route) => {
    const req = route.request();
    if (req.method() === "PUT") return route.fulfill({ json: { files: [] } });
    if (req.method() === "GET") {
      if (new URL(req.url()).searchParams.get("path") !== path)
        return route.fulfill({ status: 404, json: { error: "Missing file" } });
      return route.fulfill({ json: { content: file.content } });
    }
    const body = req.postDataJSON();
    expect(body.expected[path]).toBe(file.content);
    file.content = committedText(body, path);
    file.writes++;
    return route.fulfill({ status: 201, json: { ok: true, commit: "test" } });
  });
  return file;
}

test("a restored partial price cannot silently replace a later save in another tab", async ({
  page,
  context,
}) => {
  const file = await sharedPainting(context);
  const room = "/admin/paintings/first-thaw";
  await page.goto(room);
  await page.locator("#de-price").fill("2");
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).some(
          (key) =>
            key.startsWith("studio-autosave") &&
            JSON.parse(localStorage.getItem(key) ?? "{}").price === "2",
        ),
      ),
    )
    .toBe(true);
  const other = await context.newPage();
  await other.goto(room);
  // The browser dismisses an unanswered recovery prompt.
  await expect(other.locator("#de-price")).toHaveValue("125");
  other.once("dialog", (dialog) => dialog.accept());
  await other.reload();
  await expect(other.locator("#de-price")).toHaveValue("2");
  await page.bringToFront();
  await page.locator("#de-price").fill("250");
  await page.locator("#de-save").click();
  await expect.poll(() => file.content).toContain("price: 250.00");
  await expect(page).toHaveURL(/\/admin\/?$/);
  await other.bringToFront();
  await other.locator("#de-medium").fill("Oil on canvas");
  other.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("$250 CAD");
    await dialog.dismiss();
  });
  await other.locator("#de-save").click();
  await expect(other.locator("#de-medium")).toBeEditable();
  expect(file.writes).toBe(1);
  await other.locator("#de-price").fill("250");
  await other.locator("#de-save").click();
  await expect(other).toHaveURL(/\/admin\/?$/);
  expect(file.content).toContain("price: 250.00");
  expect(file.content).toContain('medium: "Oil on canvas"');
});

for (const reload of [false, true]) {
  test(`a lost edit reply preserves price and Sold reversals ${reload ? "after reload" : "in the same tab"}`, async ({
    page,
  }) => {
    const path = "src/content/paintings/1943x1967.md";
    let current = paintingFiles["1943x1967.md"]!;
    let writes = 0;
    await stubPreviewRenderer(page);
    await page.addInitScript(() =>
      sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
    );
    await page.route("**/api/translate", (r) =>
      r.fulfill({ json: { langs: {} } }),
    );
    await page.route("**/api/commit*", (r) => {
      const req = r.request();
      if (req.method() === "GET")
        return r.fulfill({ json: { content: current } });
      if (req.method() === "PUT") return r.fulfill({ json: { files: [] } });
      current = committedText(req.postDataJSON(), path);
      if (++writes === 1) return r.abort();
      return r.fulfill({ status: 201, json: { ok: true, commit: "test" } });
    });
    await page.goto("/admin/paintings/first-thaw");
    const price = page.locator("#de-price");
    const sold = page.locator("#de-sold");
    await expect(page.locator("#de-share")).toBeVisible();
    await price.fill("199");
    await sold.press("Space");
    if (!reload) {
      await page
        .locator("#de-detail-files")
        .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
      await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
    }
    await page.locator("#de-save").press("Enter");
    await expect.poll(() => writes).toBe(1);
    await expect(price).toBeEditable();
    expect(current).toContain("price: 199.00");
    expect(current).toContain("sold: true");
    if (reload) {
      await page.reload();
      await expect(page.locator("#de-share")).toBeVisible();
    } else {
      expect(current).toContain("detailPhotos:");
      await page.getByRole("button", { name: "Remove photo 1" }).click();
      await expect(page.locator("#de-detail-count")).toHaveText("0 of 9");
    }
    await expect(price).toHaveValue("199");
    await expect(sold).toBeChecked();
    await price.fill("125");
    await sold.press("Space");
    await page.locator("#de-save").press("Enter");
    await expect(page).toHaveURL(/\/admin\/?$/);
    expect(current).toContain("price: 125.00");
    expect(current).toContain("sold: false");
    expect(current).not.toContain("detailPhotos:");
  });
}

test("edits matching an older build survive reload and can't follow a reused file", async ({
  page,
}) => {
  const path = "src/content/paintings/winter-light.md";
  const latest = paintingFiles["winter-light.md"]!.replace(
    "price: 150.00",
    "price: 175.00\nwidthIn: 12\nheightIn: 14\ndepthIn: 1",
  ).replace("sold: false", "sold: true");
  let current = latest;
  await stubPreviewRenderer(page);
  await page.route("**/api/commit*", (route) =>
    route.fulfill({ json: { content: current } }),
  );
  const writes = await captureDraft(page);
  await page.goto("/admin/paintings/winter-light");
  await expect(page.locator("#de-price")).toHaveValue("175");
  await page.locator("#de-price").fill("150");
  await expect(page.locator("#de-sold")).toBeChecked();
  await page.locator("#de-sold").press("Space");
  for (const key of ["w", "h", "d"]) await page.locator("#de-" + key).fill("");
  await page.reload();
  await expect(page.locator("#de-share")).toBeVisible();
  await expect(page.locator("#de-price")).toHaveValue("150");
  await expect(page.locator("#de-sold")).not.toBeChecked();
  for (const key of ["w", "h", "d"])
    await expect(page.locator("#de-" + key)).toHaveValue("");

  current = latest.replace(
    "draft: false",
    'draft: false\nuploadId: "another-work"',
  );
  for (const id of ["de-save", "de-visibility"]) {
    // WebKit can still be restoring the scroll position on reload.
    // Wait for each check, so the first warning cannot cover a missed second action.
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes("/api/commit?") && r.request().method() === "GET",
      ),
      page.locator("#" + id).press("Enter"),
    ]);
    await expect(page.locator("#de-status")).toContainText("replaced");
    await expect(page.locator("#de-price")).toBeEditable();
  }
  expect(writes).toHaveLength(0);
  current = latest;
  await page.locator("#de-save").press("Enter");
  await expect(page).toHaveURL(/\/admin\/?$/);
  const saved = committedText(writes[0], path);
  expect(saved).toContain("sold: false");
  expect(saved).toContain("price: 150.00");
  expect(saved).not.toMatch(/^(width|height|depth)In:/m);
  current = saved;
  await page.goBack();
  await expect(page.locator("#de-share")).toBeVisible();
  await expect(page.locator("#de-price")).toBeEditable();
  await expect(page.locator("#de-price")).toHaveJSProperty(
    "defaultValue",
    "150",
  );
  await expect(page.locator("#de-sold")).toHaveJSProperty(
    "defaultChecked",
    false,
  );
  await expect(page.locator("#de-sold")).toBeEnabled();
  await expect(page.locator("#de-visibility")).toBeEnabled();
});

test("a close-up saved since the last build can be viewed and edited immediately", async ({
  page,
}) => {
  const path = "src/content/paintings/1943x1967.md";
  const name = "detail-11111111-1111-1111-1111-111111111111.jpg";
  const current = paintingFiles["1943x1967.md"]!.replace(
    "draft: false",
    `draft: false\ndetailPhotos: "${name}"`,
  );
  await stubPreviewRenderer(page);
  await page.route("**/api/commit*", (r) =>
    r.fulfill({ json: { content: current } }),
  );
  await page.route("**/api/photo?*", (r) =>
    r.fulfill({
      path: "tests/fixtures/site/content/paintings/2122x2118.jpg",
      contentType: "image/jpeg",
    }),
  );
  const writes = await captureDraft(page);
  await page.route("**/api/photo?*", (r) => r.fulfill({ status: 503 }), {
    times: 1,
  });
  await page.goto("/admin/paintings/first-thaw");
  // Without an unfinished photo edit, a thumbnail outage needn't
  // disable text edits or force a reload to try the photos again.
  await expect(page.locator("#de-retry-photos")).toBeVisible();
  await expect(page.locator("#de-save")).toBeEnabled();
  await page.locator("#de-retry-photos").click();
  await expect(page.locator("#de-retry-photos")).toBeHidden();
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  await expect(page.locator("#de-detail-list img")).toHaveJSProperty(
    "naturalWidth",
    2122,
  );
  await page
    .locator("#de-detail-files")
    .setInputFiles("tests/fixtures/site/content/paintings/1943x1967.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("2 of 9");
  await page.getByRole("button", { name: "Move up photo 2" }).press("Enter");
  await expect(page.locator("#de-detail-list img").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#de-detail-count")).toHaveText("2 of 9");
  // A failed thumbnail read must not retire the unsaved photo or its order.
  await page.route("**/api/photo?*", (r) => r.fulfill({ status: 503 }), {
    times: 1,
  });
  await page.reload();
  await expect(page.locator("#de-save")).toHaveText("Retry loading");
  await expect(page.locator("#de-visibility")).toBeDisabled();
  await page.locator("#de-price").fill("190");
  await page.locator("#de-save").click();
  await expect(page.locator("#de-price")).toHaveValue("190");
  expect(writes).toHaveLength(0);
  await expect(page.locator("#de-detail-count")).toHaveText("2 of 9");
  await expect(page.locator("#de-detail-list img").first()).toHaveJSProperty(
    "naturalWidth",
    1943,
  );
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(committedText(writes[0], path)).toContain(", " + name);
  expect(committedText(writes[0], path)).toContain("price: 190.00");
  expect(writes[0]?.files.filter((f) => f.path.endsWith(".jpg"))).toHaveLength(
    1,
  );
});

test("a delayed Share cannot combine an old photo with newly edited words", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) =>
        sessionStorage.setItem("shared", data.text ?? ""),
    });
  });
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-share-send")).toBeVisible();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_astro/*", async (route) => {
    if (route.request().resourceType() === "fetch") await held;
    return route.continue();
  });
  try {
    await page.locator("#de-share-send").click();
    await expect(page.locator("#de-share-status")).toHaveText("Opening…");
    await page.locator("#de-price").fill("275");
  } finally {
    release();
  }
  await expect(page.locator("#de-share-status")).toContainText(
    "tap Share again",
  );
  expect(
    await page.evaluate(() => sessionStorage.getItem("shared")),
  ).toBeNull();
  await page.locator("#de-share-send").click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("shared")))
    .toContain("$275 CAD");
  await expect(page.locator("#de-share-status")).toHaveText("Shared.");
  await page.locator("#de-sold").check();
  await expect(page.locator("#de-share-status")).toBeEmpty();
});

test("Save photo cancels a delayed download when the painting is replaced", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-share-photo")).toBeVisible();
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_astro/*", async (route) => {
    if (route.request().resourceType() === "fetch") await held;
    return route.continue();
  });
  try {
    await page.locator("#de-share-photo").click();
    await page
      .locator("#de-replace-file")
      .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
    await expect(page.locator("#photo-wrap img").first()).toHaveAttribute(
      "src",
      /^blob:/,
    );
  } finally {
    release();
  }
  await expect(page.locator("#de-share-status")).toContainText(
    "tap Save photo again",
  );
  expect(downloads).toEqual([]);
});

test("practice edits survive a second edit and a change of visibility", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  const room = "/admin/paintings/first-thaw";
  await page.goto(room);
  await expect(page.locator("#de-save")).toBeEnabled();
  await page.locator("#de-price").fill("381");
  await page.locator("#de-medium").fill("Oil");
  await page.locator("#de-w").fill("");
  await page.locator("#de-visibility").click();
  await expect(page).toHaveURL("/admin");
  await page.goto(room);
  await expect(page.locator("#de-visibility")).toHaveText("Publish");
  await expect(page.locator("#de-price")).toHaveValue("381");
  await expect(page.locator("#de-medium")).toHaveValue("Oil");
  await expect(page.locator("#de-w")).toHaveValue("");
  await expect(page.locator("#de-share")).toBeHidden();
  await page.locator("#de-desc").fill("Second edit");
  await page.locator("#de-save").click();
  await expect(page).toHaveURL("/admin");
  const draft = page
    .locator('[data-group="drafts"] .row-card')
    .filter({ hasText: "First Thaw" });
  await expect(draft).toContainText("$381 CAD");
  await page.goto(room);
  await expect(page.locator("#de-desc")).toHaveValue("Second edit");
  await expect(page.locator("#de-price")).toHaveValue("381");
  // Full local storage must leave her on the editable form.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "studio-practice-v1")
        throw new DOMException("Full", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await page.locator("#de-price").fill("412");
  await page.locator("#de-save").press("Enter");
  await expect(page.locator("#de-status")).toContainText(
    "couldn’t save your practice changes",
  );
  await expect(page.locator("#de-price")).toBeEditable();
  await expect(page.locator("#de-price")).toHaveValue("412");
});

test("draft edits update the buyer preview without flashing", async ({
  page,
}) => {
  await page.goto("/admin/paintings/new");
  await page.locator("#pv-title").press("Enter");
  await expect(page.locator("#de-title")).toBeFocused();
  await page.locator("#de-title").fill("Test Thaw");
  // Preview fields don't animate on update, since a fade per keystroke
  // flickers while typing.
  const pulses = await page.evaluate(() =>
    ["#pv-title", "#pv-price", "#pv-meta", "#pv-desc"].map(
      (sel) => document.querySelector(sel)?.getAnimations().length ?? -1,
    ),
  );
  expect(pulses).toEqual([0, 0, 0, 0]);
  await expect(page.locator("#pv-title")).toHaveText("Test Thaw");
  await page.locator("#pv-price").click();
  await expect(page.locator("#de-price")).toBeFocused();
  await page.locator("#de-price").fill("200");
  await page.locator("#de-w").fill("24");
  await page.locator("#de-h").fill("36");
  await page.locator("#de-d").fill("1");
  await page.locator("#de-medium").fill("Oil on canvas");
  await page.locator("#de-alt").fill("Blue waves");
  const desc = page.locator("#de-desc");
  await expect(desc).toBeVisible();
  const empty = (await desc.boundingBox())?.height ?? 0;
  await desc.fill(
    "First paragraph.\n\nSecond paragraph.\nThird.\nFourth.\nFifth.\nSixth.",
  );
  await expect
    .poll(async () => (await desc.boundingBox())?.height ?? 0, {
      timeout: 5000,
    })
    .toBeGreaterThan(empty + 40);
  // No scrollbar, so all the text stays visible.
  expect(
    await desc.evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(2);
  await expect(page.locator("#pv-price")).toHaveText("$200 CAD");
  await expect(page.locator("#pv-meta")).toHaveText(
    "Oil on canvas · 24 × 36 × 1 in",
  );
  await expect(page.locator("#pv-desc")).toContainText("First paragraph.");
  await expect(page.locator("#pv-desc")).toContainText("Second paragraph.");
});

type PaintingCommit = {
  files: { path: string; contentBase64: string }[];
};

function committedText(commit: PaintingCommit | undefined, path: string) {
  const file = commit?.files.find((f) => f.path === path);
  if (!file) throw new Error("Missing committed file " + path);
  return Buffer.from(file.contentBase64, "base64").toString();
}

// Exercise the real save path but capture its files locally.
async function captureDraft(
  page: Page,
  {
    hold,
    listing = [],
  }: { hold?: Promise<void>; listing?: string[] | null } = {},
) {
  const commits: PaintingCommit[] = [];
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await page.route("**/api/commit*", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      commits.push(request.postDataJSON());
      await hold;
      await route.fulfill({ status: 201, json: { ok: true, commit: "test" } });
    } else if (request.method() === "PUT") {
      if (listing === null)
        await route.fulfill({ status: 502, json: { error: "GitHub is down" } });
      else await route.fulfill({ json: { files: listing } });
    } else if (request.url().includes("translations")) {
      // A new painting has no translation file yet.
      await route.fulfill({ status: 404, json: { error: "File not found" } });
    } else {
      await route.fallback();
    }
  });
  return commits;
}

async function prepareDraft(
  page: Page,
  title: string,
  options?: Parameters<typeof captureDraft>[1],
) {
  const commits = await captureDraft(page, options);
  await fillDraft(page, title);
  return commits;
}

async function savedSize(commits: PaintingCommit[]) {
  await expect
    .poll(() => commits.length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  const photo = commits[0]?.files.find((f) => f.path.endsWith(".jpg"));
  if (!photo) throw new Error("Missing saved photo");
  const { width, height } = await sharp(
    Buffer.from(photo.contentBase64, "base64"),
  ).metadata();
  return [width, height];
}

test("a draft recovers the original, adjustments and close-ups and clears them after save", async ({
  page,
  browserName,
}) => {
  const writes = await captureDraft(page);
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/new");
  await page.locator("#de-title").fill("Here and There");
  await page.locator("#de-price").fill("80");
  // Fail if the worker quietly falls back on a supported browser.
  if (browserName === "chromium")
    await page.evaluate(() => {
      const orig = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) {
        if (quality === 0.85 && type === "image/jpeg")
          throw new Error("Unexpected main-thread export");
        orig.call(this, cb, type, quality);
      };
    });
  const dir = "tests/fixtures/site/content/paintings/";
  await page.locator("#de-photo").setInputFiles(dir + "2122x2118.jpg");
  const meta = page.locator("#de-photo-meta");
  await expect(meta).toContainText("2122 × 2118");
  await page.locator("#de-rotate-90").click();
  await expect(meta).toContainText("2118 × 2122");
  await page.locator("#de-fix").click();
  await page.locator("#pf-whole").click();
  await page.locator("#pf-warm").fill("20");
  await page.locator("#pf-done").click();
  await page.locator("#de-detail-files").setInputFiles(dir + "1943x1967.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  await page.reload();
  await expect(page.locator("#de-title")).toHaveValue("Here and There");
  await expect(meta).toContainText("2118 × 2122");
  await expect(page.locator("#de-detail-list img")).toHaveJSProperty(
    "naturalWidth",
    1943,
  );
  await page.locator("#de-fix").click();
  await expect(page.locator("#pf-warm")).toHaveValue("20");
  await page.locator("#pf-cancel").click();
  await page.locator("#de-save-draft").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  const files = writes[0]?.files.filter((f) => f.path.endsWith(".jpg"));
  expect(files).toHaveLength(2);
  const image = files?.find((f) => f.path.endsWith("here-and-there.jpg"));
  if (!image) throw new Error("No main image");
  const saved = await sharp(
    Buffer.from(image.contentBase64, "base64"),
  ).metadata();
  expect([saved.width, saved.height]).toEqual([2118, 2122]);
  if (browserName === "chromium")
    expect(saved.icc?.toString("latin1").replaceAll("\0", "")).toContain(
      "Display P3",
    );
  expect(
    await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const req = indexedDB.open("studio-photos");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const count = req.result
              .transaction("snapshots")
              .objectStore("snapshots")
              .count();
            count.onsuccess = () => resolve(count.result);
            count.onerror = () => reject(count.error);
            req.result.close();
          };
        }),
    ),
  ).toBe(0);
});

test("a late save leaves the next painting and its backup alone", async ({
  page,
}) => {
  const content = readFileSync(
    "tests/fixtures/site/content/paintings/1943x1967.md",
    "utf8",
  );
  await stubPreviewRenderer(page);
  await page.route("**/api/commit*", (route) =>
    route.fulfill({ json: { content } }),
  );
  let release: (() => void) | undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const commits = await captureDraft(page, { hold });
  const backups = () =>
    page.evaluate(() =>
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith("studio-autosave"))
        .sort(),
    );
  try {
    await page.goto("/admin/paintings/first-thaw");
    await page.locator("#de-price").fill("206");
    await page.locator("#de-save").click();
    await expect.poll(() => commits.length).toBe(1);
    await page.locator(".crumbs a").first().click();
    await page.locator('a.nav-cta[href="/admin/paintings/new"]').click();
    await expect(page.locator("#main")).toHaveAttribute(
      "data-studio-wired",
      /draft/,
    );
    await page.locator("#de-title").fill("My next painting");
    await expect.poll(backups).toHaveLength(2);
  } finally {
    release?.();
  }
  // Wait for the first save to clear its own backup before reloading.
  await expect.poll(backups).toEqual([expect.stringContaining("|draft|")]);
  await expect(page).toHaveURL(/\/admin\/paintings\/new$/);
  await page.reload();
  await expect(page.locator("#de-title")).toHaveValue("My next painting");
});

test("an immediate save waits for the rotated JPEG", async ({ page }) => {
  const commits = await prepareDraft(page, "North Shore");
  await expect(page.locator("#ar-stage model-viewer")).toBeAttached({
    timeout: 15000,
  });
  // Hold only the rotated JPEG export until Save is waiting for it.
  await page.evaluate(() => {
    // Exercise the HTML canvas fallback, including export failures.
    Object.defineProperty(window, "Worker", { value: undefined });
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      if (this.width !== 1967 || this.height !== 1943)
        return original.call(this, callback, ...args);
      window.addEventListener(
        "finish-export",
        () => original.call(this, callback, ...args),
        { once: true },
      );
    };
    document.getElementById("de-rotate-90")?.click();
    document.getElementById("de-save-draft")?.click();
  });
  await expect(page.locator("#de-status")).toContainText(
    "Getting the photo ready",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("finish-export")));
  expect(await savedSize(commits)).toEqual([1967, 1943]);
});

test("publishing saves detail photos and translations and queues a single announcement when ticked", async ({
  page,
}) => {
  let postedNotify: { email?: boolean } | null = null;
  let asked: { locales?: string[]; words?: { title?: string } } = {};
  await page.route("**/api/translate", async (route) => {
    asked = route.request().postDataJSON() as typeof asked;
    await route.fulfill({
      json: {
        langs: Object.fromEntries(
          (asked.locales ?? []).map((c) => [c, { title: `${c} title` }]),
        ),
      },
    });
  });
  await page.route("**/api/notify", async (route) => {
    postedNotify = route.request().postDataJSON();
    await route.fulfill({
      json: { emailed: true, emailTotal: 3 },
    });
  });
  const commits = await prepareDraft(page, "Channel Check");
  await page.locator("#de-price").fill("125.005");
  await expect(page.locator("#pv-price")).toHaveText("$125.01 CAD");
  const photo = (name: string) => ({
    name,
    mimeType: "image/jpeg",
    buffer: readFileSync("tests/fixtures/site/content/paintings/" + name),
  });
  await page.locator("#de-detail-files").setInputFiles([
    photo("2122x2118.jpg"),
    {
      name: "broken.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("broken"),
    },
    photo("1943x1967.jpg"),
  ]);
  await expect(page.locator("#de-detail-count")).toHaveText("2 of 9");
  await expect(page.locator("#de-status")).toContainText(
    "Couldn't add photo 2",
  );
  await page.locator("#de-notify-email").check();
  page.on("dialog", async (dialog) => {
    expect(dialog.message()).toContain('Publish "Channel Check" now?');
    expect(dialog.message()).toContain("Your list will be emailed");
    await dialog.accept();
  });
  await page.locator("#de-publish").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 25_000 });
  expect(commits).toHaveLength(1);
  const [commit] = commits;
  expect(asked.words?.title).toBe("Channel Check");
  expect(asked.locales).toContain("fr");
  const translation = committedText(
    commit,
    "src/content/translations/channel-check.json",
  );
  expect(JSON.parse(translation).fr.title).toBe("fr title");
  const extras = commit?.files.filter((f) => f.path.includes("/detail-")) ?? [];
  expect(extras).toHaveLength(2);
  for (const extra of extras)
    expect(extra.path).toMatch(
      /^src\/content\/paintings\/detail-[a-f0-9-]+\.jpg$/,
    );
  const md = committedText(commit, "src/content/paintings/channel-check.md");
  expect(md).toContain("price: 125.01");
  expect(postedNotify).toBeNull();
  expect(md).toMatch(/^announcementId: "[a-f0-9-]+"$/m);
  // Estimated dimensions from the preview must never become real measurements.
  expect(md).not.toMatch(/^(widthIn|heightIn|depthIn):/m);
  expect(md).toContain(
    "detailPhotos: " +
      JSON.stringify(extras.map((f) => f.path.split("/").pop()).join(", ")),
  );
});

test("without photo storage a failed upload warns before retrying with fewer close-ups", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", { value: undefined }),
  );
  const dir = "tests/fixtures/site/content/paintings/";
  await page.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  const writes = await prepareDraft(page, "Morning Sky");
  let failed = false;
  await page.route("**/api/commit*", (r) => {
    if (r.request().method() === "GET")
      return r.fulfill({ status: 404, json: {} });
    if (r.request().method() === "POST" && !failed) {
      failed = true;
      return r.fulfill({ status: 503, json: { error: "Try later" } });
    }
    return r.fallback();
  });
  const add = page.locator("#de-detail-files");
  const save = page.locator("#de-save-draft");
  await add.setInputFiles(dir + "2122x2118.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  await save.click();
  await expect(page.locator("#de-status")).toContainText("Try later");
  await page.reload();
  await expect(page.locator("#de-title")).toHaveValue("Morning Sky");
  await page.locator("#de-photo").setInputFiles(dir + "1943x1967.jpg");
  let warning = "";
  page.once("dialog", (d) => {
    warning = d.message();
    return d.dismiss();
  });
  await save.click();
  await expect.poll(() => warning).toContain("1 extra photo");
  await expect(add).toBeEnabled();
  expect(writes).toHaveLength(0);
  await add.setInputFiles(dir + "2122x2118.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  await save.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(
    committedText(writes[0], "src/content/paintings/morning-sky.md"),
  ).toContain("detailPhotos:");
});

test("a lost upload response recovers the original draft without a second commit", async ({
  page,
}) => {
  await prepareDraft(page, "Copper River");
  const path = "src/content/paintings/copper-river.md";
  let saved = "";
  let attempts = 0;
  let offline = true;
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      attempts++;
      const body = req.postDataJSON();
      expect(body.expected).toEqual({ [path]: null });
      saved = committedText(body, path);
      await route.abort();
    } else if (
      req.method() === "GET" &&
      new URL(req.url()).searchParams.get("path") === path
    ) {
      if (offline)
        await route.fulfill({ status: 503, json: { error: "Offline" } });
      else await route.fulfill({ json: { content: saved } });
    } else await route.fallback();
  });
  await page.locator("#de-save-draft").click();
  await expect(page.locator("#de-status")).toContainText("Offline");
  expect(saved).toMatch(/^uploadId: "[a-f0-9-]+"$/m);
  offline = false;
  await page.reload();
  await expect(page.locator("#de-title")).toHaveValue("Copper River");
  await page.locator("#de-save-draft").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(attempts).toBe(1);
});

test("a changed upload can be left alone while saving a separate painting", async ({
  page,
}) => {
  const writes = await prepareDraft(page, "Copper River");
  const oldPath = "src/content/paintings/copper-river.md";
  const newPath = "src/content/paintings/high-water.md";
  let saved = "";
  let offline = true;
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && !saved) {
      saved = committedText(req.postDataJSON(), oldPath);
      return route.abort();
    }
    if (
      req.method() === "GET" &&
      new URL(req.url()).searchParams.get("path") === oldPath
    ) {
      if (offline)
        return route.fulfill({ status: 503, json: { error: "Offline" } });
      return route.fulfill({ json: { content: saved } });
    }
    return route.fallback();
  });
  const save = page.locator("#de-save-draft");
  const separate = page.locator("#de-separate");
  await save.click();
  await expect(page.locator("#de-status")).toContainText("Offline");
  offline = false;
  saved = saved.replace("price: 50.00", "price: 250.00");
  await page.reload();
  await page.locator("#de-title").fill("High Water");
  await page
    .locator("#de-photo")
    .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
  await save.click();
  await expect(page.locator("#de-status")).toContainText(
    "painting has changed",
  );
  await separate.click(); // Dismissed by default.
  await expect(separate).toBeVisible();
  expect(writes).toHaveLength(0);
  page.once("dialog", (d) => d.accept());
  await separate.click();
  await expect(separate).toBeHidden();
  await save.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ expected: { [newPath]: null } });
  expect(committedText(writes[0], newPath)).toContain('title: "High Water"');
  expect(writes[0]?.files.some((f) => f.path.includes("copper-river"))).toBe(
    false,
  );
});

test("a failed photo correction resends the replacement instead of confirming the first save", async ({
  page,
}) => {
  await prepareDraft(page, "Morning Mist");
  const path = "src/content/paintings/morning-mist.md";
  const attempts: PaintingCommit[] = [];
  let saved = "";
  let offline = true;
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      expect(body.expected[path]).toBe(saved || null);
      attempts.push(body);
      if (attempts.length === 2)
        return route.fulfill({ status: 503, json: { error: "Try later" } });
      saved = committedText(body, path);
      if (offline) return route.abort();
      return route.fulfill({ status: 201, json: { ok: true, commit: "test" } });
    }
    if (req.method() !== "GET") return route.fallback();
    return offline
      ? route.fulfill({ status: 503, json: { error: "Offline" } })
      : route.fulfill({ json: { content: saved } });
  });
  const save = page.locator("#de-save-draft");
  await save.click();
  await expect(page.locator("#de-status")).toContainText("Offline");
  offline = false;
  const preview = page.locator("#de-photo-preview");
  const before = await preview.getAttribute("src");
  await page
    .locator("#de-photo")
    .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
  await expect(preview).not.toHaveAttribute("src", before ?? "");
  page.on("dialog", (dialog) => dialog.accept());
  await save.click();
  await expect(page.locator("#de-status")).toContainText("Try later");
  await save.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(attempts).toHaveLength(3);
  const photos = attempts.map(
    (body) => body.files.find((f) => f.path.endsWith(".jpg"))?.contentBase64,
  );
  expect(photos[1]).toBeTruthy();
  expect(photos[2] === photos[1] && photos[2] !== photos[0]).toBe(true);
  expect(saved).toContain("photoVersion:");
});

test("a corrected retry edits the original publication and keeps its single announcement", async ({
  page,
}) => {
  await prepareDraft(page, "Coper Bay");
  const path = "src/content/paintings/coper-bay.md";
  let saved = "";
  let offline = true;
  const writes: PaintingCommit[] = [];
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      expect(body.expected).toEqual({ [path]: saved || null });
      expect(body.delete).toBeUndefined();
      writes.push(body);
      if (writes.length === 2)
        return route.fulfill({
          status: 503,
          json: { error: "Temporary outage" },
        });
      saved = committedText(body, path);
      if (offline) return route.abort();
      return route.fulfill({ status: 201, json: { ok: true, commit: "test" } });
    }
    if (
      req.method() !== "GET" ||
      new URL(req.url()).searchParams.get("path") !== path
    )
      return route.fallback();
    if (offline)
      return route.fulfill({ status: 503, json: { error: "Offline" } });
    return route.fulfill({ json: { content: saved } });
  });
  const publish = page.locator("#de-publish");
  await page
    .locator("#de-detail-files")
    .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  await page.locator("#de-notify-email").check();
  page.once("dialog", (dialog) => dialog.accept());
  await publish.click();
  await expect(page.locator("#de-status")).toContainText("Offline");
  const announcement = saved.match(/^announcementId: .+$/m)?.[0];
  expect(announcement).toBeTruthy();
  const detail = saved.match(/^detailPhotos: .+$/m)?.[0];
  expect(detail).toBeTruthy();
  offline = false;
  await page.locator("#de-price").fill("180");
  await page.locator("#de-desc").fill("Late light on the water.");
  page.once("dialog", (dialog) => dialog.dismiss());
  await publish.click();
  await expect(page.locator("#de-desc")).toBeEditable();
  expect(writes).toHaveLength(1);
  // Simulate losing the tab, including its private storage. The shared
  // recovery copy must still associate the edits with the first save.
  await page.evaluate(() => sessionStorage.clear());
  page.once("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(page.locator("#de-desc")).toHaveValue(
    "Late light on the water.",
  );
  await page.locator("#de-title").fill("Copper Bay");
  page.on("dialog", (dialog) => dialog.accept());
  await publish.click();
  await expect(page.locator("#de-status")).toContainText("Temporary outage");
  // A price correction failed after the reload. Retrying it must keep
  // the already saved close-up, including the physical photo file.
  await publish.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(writes).toHaveLength(3);
  expect(saved).toContain('title: "Copper Bay"');
  expect(saved).toContain("price: 180.00");
  expect(saved).toContain("Late light on the water.");
  expect(saved).toContain('slugHistory: "coper-bay"');
  expect(saved).toContain('image: "coper-bay.jpg"');
  expect(saved.match(/^announcementId: .+$/gm)).toEqual([announcement]);
  expect(saved.match(/^detailPhotos: .+$/gm)).toEqual([detail]);
  expect(writes[2]?.files.some((f) => f.path.endsWith(".jpg"))).toBe(false);
});

test("recovered fields cannot undo a newer sale, price, cancelled schedule or opt-out", async ({
  page,
}) => {
  const path = "src/content/paintings/hidden-study.md";
  let current = paintingFiles["hidden-study.md"]!.replace(
    "draft: true",
    'draft: true\npublishOn: "2999-04-01"',
  );
  current = current.replace("sold: false", "sold: true");
  const original = current;
  let writes = 0;
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await page.route("**/api/translate", (r) =>
    r.fulfill({ json: { langs: {} } }),
  );
  await page.route("**/api/commit*", (r) => {
    const req = r.request();
    if (req.method() === "GET")
      return r.fulfill({ json: { content: current } });
    if (req.method() === "PUT") return r.fulfill({ json: { files: [] } });
    current = committedText(req.postDataJSON(), path);
    if (++writes === 1) return r.abort();
    return r.fulfill({ status: 201, json: { ok: true, commit: "test" } });
  });
  await page.goto("/admin/paintings/hidden-study");
  const email = page.locator("#de-notify-email");
  const save = page.locator("#de-save");
  await expect(page.locator("#de-publish-on")).toHaveValue("2999-04-01");
  await page.locator("#de-sold").press("Space");
  await page.locator("#de-price").fill("199.00");
  await page.locator("#de-publish-on").fill("2999-06-01");
  await email.check();
  await save.click();
  await expect.poll(() => writes).toBe(1);
  await expect(email).toBeEnabled();
  expect(current).toContain('alertOnPublish: "email"');
  // Leave a real unsaved field alongside the recovered fields.
  await page.locator("#de-medium").fill("Gouache");
  await page.reload();
  await expect(email).toBeChecked();
  await expect(email).toHaveJSProperty("defaultChecked", true);
  expect(current).toContain("sold: false");
  current = original.replace(/^publishOn:.*\n/m, "");
  await page.reload();
  await expect(page.locator("#de-del")).toBeEnabled();
  await expect(page.locator("#de-medium")).toHaveValue("Gouache");
  await expect(page.locator("#de-price")).toHaveValue("120");
  await expect(page.locator("#de-sold")).toBeChecked();
  await expect(page.locator("#de-publish-on")).toHaveValue("");
  await expect(email).not.toBeChecked();
  await save.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(current).toContain("price: 120.00");
  expect(current).toContain("sold: true");
  expect(current).toContain('medium: "Gouache"');
  expect(current).not.toContain("publishOn");
  expect(current).not.toContain("alertOnPublish");
});

test("a failed scheduled save restores her unchecked email choice and cannot publish from Trash", async ({
  page,
}) => {
  const path = "src/content/paintings/hidden-study.md";
  const scheduled = readFileSync(
    "tests/fixtures/site/content/paintings/hidden-study.md",
    "utf8",
  ).replace(
    "draft: true",
    'draft: true\npublishOn: "2999-04-01"\nalertOnPublish: "email"',
  );
  let current = scheduled;
  const commits: PaintingCommit[] = [];
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "PUT") await route.fulfill({ json: { files: [] } });
    else if (req.method() === "GET")
      await route.fulfill({ json: { content: current } });
    else {
      const body = req.postDataJSON();
      commits.push(body);
      expect(body.expected[path]).toBe(scheduled);
      if (commits.length === 1)
        await route.fulfill({
          status: 503,
          json: { error: "Simulated outage" },
        });
      else
        await route.fulfill({
          status: 201,
          json: { ok: true, commit: "test" },
        });
    }
  });
  await page.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  await page.goto("/admin/paintings/hidden-study");
  const email = page.locator("#de-notify-email");
  await expect(email).toBeChecked();
  await expect(page.locator("#de-publish-on")).toHaveValue("2999-04-01");
  await email.uncheck();
  await page.locator("#de-sold").press("Space");
  await page.locator("#de-publish-on").fill("2999-05-01");
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText("Simulated outage");
  await expect(page.locator("#de-desc")).toBeEditable();
  await page.reload();
  await expect(page.locator("#de-publish-on")).toHaveValue("2999-05-01");
  await expect(email).not.toBeChecked();
  current = scheduled.replace("draft: true", "draft: true\ntrash: true");
  await page.locator("#de-visibility").click();
  await expect(page.locator("#de-status")).toContainText("Trash");
  expect(commits).toHaveLength(1);
  current = scheduled;
  // The file already differs when the room reopens. A retry must ask
  // before replacing the saved choices, even on an unrelated edit.
  await page.locator("#de-price").fill("180");
  let warning = "";
  page.once("dialog", (dialog) => {
    warning = dialog.message();
    return dialog.dismiss();
  });
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText("Nothing was saved");
  expect(warning).toContain("Available in the collection, sold here");
  expect(warning).toContain("Publish date");
  expect(warning).toContain("Email my list");
  expect(commits).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(commits).toHaveLength(2);
  const md = committedText(commits[1], path);
  expect(md).toContain('publishOn: "2999-05-01"');
  expect(md).not.toMatch(/alertOnPublish|announcementId/);
});

test("an undated draft stays private and remembers the email choice until confirmed publication", async ({
  page,
}) => {
  const path = "src/content/paintings/hidden-study.md";
  let current = readFileSync(
    "tests/fixtures/site/content/paintings/hidden-study.md",
    "utf8",
  );
  await page.route("**/api/commit*", (route) =>
    route.fulfill({ json: { content: current } }),
  );
  const commits = await captureDraft(page);
  await page.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  const room = "/admin/paintings/hidden-study";
  await page.goto(room);
  await page.locator("#de-notify-email").check();
  const when = page.locator("#de-publish-on");
  await when.fill("2001-01-02");
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText("future date");
  expect(commits).toHaveLength(0);
  await when.fill("");
  await page.locator("#de-save").click();
  await expect(page.locator("#admin-status")).toContainText("stays private");
  current = committedText(commits[0], path);
  expect(current).toMatch(/^draft: true$/m);
  expect(current).toMatch(/^alertOnPublish: "email"$/m);
  expect(current).not.toMatch(/publishOn:|announcementId:/);
  await page.goto(room);
  await expect(page.locator("#de-notify-email")).toBeChecked();
  // Leaving while translations are still being prepared must not publish
  // the draft or announce it after she has started on something else.
  let release: () => void = () => {};
  const paused = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "**/api/translate",
    async (route) => {
      await paused;
      await route.fulfill({ json: { langs: {} } });
    },
    { times: 1 },
  );
  const visibility = await page.locator("#de-visibility").elementHandle();
  const translating = page.waitForRequest("**/api/translate");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#de-visibility").click();
  await translating;
  await page.locator(".crumbs a").first().click();
  await expect(page.locator("#edit-list")).toBeAttached();
  release();
  await expect.poll(() => visibility.getAttribute("aria-busy")).toBeNull();
  expect(commits).toHaveLength(1);
  await page.goto(room);
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Your list will be emailed");
    await dialog.accept();
  });
  await page.locator("#de-visibility").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  const live = committedText(commits[1], path);
  expect(live).toMatch(/^draft: false$/m);
  expect(live).toMatch(/^announcementId:/m);
  expect(live).not.toMatch(/publishOn:|alertOnPublish:/);
});

test("unpublishing clears any stale date and email request", async ({
  page,
}) => {
  const path = "src/content/paintings/1943x1967.md";
  const content = readFileSync(
    "tests/fixtures/site/content/paintings/1943x1967.md",
    "utf8",
  ).replace(
    "draft: false",
    'draft: false\npublishOn: "2001-01-02"\nalertOnPublish: "email"\nannouncementId: "earlier"',
  );
  await page.route("**/api/commit*", (route) =>
    route.fulfill({ json: { content } }),
  );
  const commits = await captureDraft(page);
  await page.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/first-thaw");
  await page.locator("#de-visibility").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  const md = committedText(commits[0], path);
  expect(md).toMatch(/^draft: true$/m);
  expect(md).not.toMatch(/publishOn:|alertOnPublish:|announcementId:/);
});

test("dismissing the publish ask keeps the draft", async ({ page }) => {
  const commits = await prepareDraft(page, "Second Thoughts");
  const publish = page.locator("#de-publish");
  const [message] = await Promise.all([
    page.waitForEvent("dialog").then(async (dialog) => {
      await dialog.dismiss();
      return dialog.message();
    }),
    publish.click(),
  ]);
  expect(message).toContain("Second Thoughts");
  await expect(publish).toHaveText("Publish painting");
  expect(commits).toHaveLength(0);
  await expect(page).toHaveURL(/\/admin\/paintings\/new/);
});

test("draft refuses a title another painting owns", async ({ page }) => {
  await page.route("**/api/commit*", (route) =>
    route.fulfill({
      json: { content: '---\ntitle: "First Thaw"\nprice: 125.00\n---\n\nBody' },
    }),
  );
  const commits = await prepareDraft(page, "First Thaw", {
    listing: ["first-thaw.md"],
  });
  await page.locator("#de-save-draft").click();
  // Titles determine page links, so a duplicate title stops the save with
  // an error and nothing is committed.
  await expect(page.locator("#de-status")).toContainText(
    'Another painting is already called "First Thaw"',
    { timeout: 15_000 },
  );
  expect(commits).toHaveLength(0);
});

test("a late 3D viewer cannot replace a newer photo's failed preview", async ({
  page,
}) => {
  // Hold the model tools, then the viewer, to test both independent waits.
  const held: Route[] = [];
  await page.route(
    /\/js\/[a-f0-9]+\/(ar-tooling|model-viewer)\.js$/,
    (route) => {
      held.push(route);
    },
  );
  await page.route("**/api/suggest", (route) =>
    route.fulfill({
      json:
        route.request().method() === "GET"
          ? { enabled: true }
          : { titles: ["First"], description: "Thaw", alt: "Snow" },
    }),
  );
  await page.goto("/admin/paintings/new");
  const photo = page.locator("#de-photo");
  await photo.setInputFiles(
    "tests/fixtures/site/content/paintings/1943x1967.jpg",
  );
  await expect.poll(() => held.length).toBe(1);
  // Ideas need the JPEG alone.
  await page.locator("#de-suggest-go").click();
  await expect(page.locator("#de-suggest-out")).toBeVisible();
  await held[0]?.continue();
  await expect.poll(() => held.length, { timeout: 15000 }).toBe(2);
  await page.evaluate(() => {
    if (!window.ArTooling) throw new Error("Missing tools");
    window.ArTooling = {
      ...window.ArTooling,
      buildArModels: () => Promise.reject(new Error("Second build failed")),
    };
  });
  await photo.setInputFiles(
    "tests/fixtures/site/content/paintings/2122x2118.jpg",
  );
  const stage = page.locator("#ar-stage");
  await expect(stage).toContainText("can still save");
  await held[1]?.fulfill({
    contentType: "application/javascript",
    body: 'customElements.define("model-viewer", class extends HTMLElement {});',
  });
  await page.evaluate(() =>
    customElements.whenDefined("model-viewer").then(() => {}),
  );
  await expect(stage).toContainText("can still save");
  await expect(stage.locator("model-viewer")).toHaveCount(0);
});

test("a draft builds a wall preview and waits for dimension edits to settle before rebuilding", async ({
  page,
}) => {
  await page.goto("/admin/paintings/new");
  await page
    .locator("#de-photo")
    .setInputFiles("tests/fixtures/site/content/paintings/1943x1967.jpg");
  await expect(page.locator("#de-photo-preview")).toBeVisible();
  await expect(page.locator("#de-photo-empty")).toBeHidden();
  await expect(page.locator("#de-photo-tools")).toBeVisible();
  // The waiting box is replaced by the viewer automatically.
  const viewer = page.locator("#ar-stage model-viewer");
  await expect(viewer).toBeAttached({ timeout: 30_000 });
  await expect(viewer).toHaveAttribute("touch-action", "pan-y");
  await expect(page.locator("#de-ar-waiting")).toBeHidden();
  // Typing a width shouldn't replace the viewer immediately; keystrokes are
  // debounced into one rebuild. Hold this exact node, since a locator would
  // find the replacement and hide the problem.
  const node = await viewer.elementHandle();
  expect(node !== null).toBe(true);
  const srcBefore = await viewer.getAttribute("src");
  await page.locator("#de-w").fill("20");
  expect(await node?.evaluate((el) => el.isConnected)).toBe(true);
  // The rebuild still happens after typing stops, with a new model URL.
  await expect
    .poll(
      async () => page.locator("#ar-stage model-viewer").getAttribute("src"),
      { timeout: 30_000 },
    )
    .not.toBe(srcBefore);
  await viewer.scrollIntoViewIfNeeded();
  await expect(viewer).toHaveJSProperty("loaded", true, { timeout: 15_000 });
});

test("the edit room loads the saved painting and blocks an invalid change", async ({
  page,
}) => {
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-notify-email")).toHaveCount(0);
  await expect(page.locator("#de-title")).toHaveValue("First Thaw");
  await expect(page.locator("#pv-title")).toHaveText("First Thaw");
  await expect(page.locator("#pv-price")).toHaveText("$125 CAD");
  await expect(page.locator("#de-save")).toHaveText("Save changes");
  await expect(page.locator("#de-del")).toHaveText("Delete");
  const preview = page.locator("#de-preview");
  await expect(preview).toHaveAttribute("href", "/admin/preview/first-thaw");
  await expect(preview).toHaveAttribute("target", "_blank");
  await expect(page.locator("#de-publish-on")).toHaveCount(0);
  await expect(page.locator("#de-replace-file")).not.toHaveAttribute("capture");
  await expect(page.locator("#de-replace")).toHaveText("Replace photo");
  // The studio has no inquiry form.
  await expect(page.locator("#inquiry-form")).toHaveCount(0);
  await expect(page.locator(".crumbs a")).toHaveAttribute("href", "/admin");
  // Live preview follows edits.
  await page.locator("#de-price").fill("175");
  await expect(page.locator("#pv-price")).toHaveText("$175 CAD");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /edit/,
  );
  await page.locator("#de-title").fill("");
  await expect(page.locator("#de-desc")).toHaveValue(/^\S/);
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText(
    "Title and a valid price are required.",
    { timeout: 10_000 },
  );
  // Toast text fades in, and room errors are pinned to the top.
  await expect(page.locator("#de-status")).toHaveClass(/toast-in/);
  const pos = await page.locator("#de-status").evaluate((el) => {
    const s = getComputedStyle(el);
    return { position: s.position, top: s.top, bottom: s.bottom };
  });
  expect(pos.position).toBe("fixed");
  // The toast sits below the sticky header. Chrome reports bottom as a used
  // pixel value once top is set on a fixed box, so check top instead.
  const top = Number.parseFloat(pos.top);
  expect(top).toBeGreaterThan(60);
  expect(top).toBeLessThan(200);
});

test("delete asks in a modal, never on one tap", async ({ page }) => {
  await page.clock.install();
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /edit/,
  );
  await expect(page.locator(".eyebrow")).toHaveText(
    "EDITING · ONLY YOU CAN SEE THIS",
  );
  const del = page.locator("#de-del");
  const modal = page.locator("#de-confirm");
  const yes = page.locator("#de-confirm-yes");
  await del.click();
  await expect(modal).toBeVisible();
  await expect(page.locator("#de-confirm-body")).toContainText("trash");
  // The confirm button starts disabled with a countdown, so a single tap
  // does nothing. The room's own button keeps its meaning.
  await expect(yes).toBeDisabled();
  await expect(yes).toHaveText(/Move to trash \(\d\)/);
  await expect(del).toHaveText("Delete");
  await expect(page).toHaveURL(/\/admin\/paintings\/first-thaw/);
  // "Keep it" and Escape both cancel.
  await page.locator("#de-confirm-no").click();
  await expect(modal).toBeHidden();
  await del.click();
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  // Measure only the countdown. Wall time during a slow click or while
  // other browsers are running must not advance this test's clock.
  await page.clock.pauseAt(
    new Date((await page.evaluate(() => Date.now())) + 60000),
  );
  await del.click();
  await page.clock.runFor(3499);
  await expect(yes).toBeDisabled();
  await page.clock.runFor(1);
  await expect(yes).toBeEnabled();
  await expect(yes).toHaveText("Move to trash");
});

test("an open crop cannot overwrite a replacement and sharing uses the saved JPEG before rebuild", async ({
  page,
  context,
}) => {
  const dir = "tests/fixtures/site/content/paintings/";
  const md = "src/content/paintings/1943x1967.md";
  let current = readFileSync(dir + "1943x1967.md", "utf8");
  let photo = readFileSync(dir + "1943x1967.jpg");
  let writes = 0;
  await context.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await context.route("**/api/photo*", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: photo }),
  );
  await context.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  await context.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "GET")
      return route.fulfill({ json: { content: current } });
    if (req.method() === "PUT") return route.fulfill({ json: { files: [] } });
    const body: PaintingCommit = req.postDataJSON();
    current = committedText(body, md);
    const jpg = body.files.find((f) => f.path.endsWith("/1943x1967.jpg"));
    if (!jpg) throw new Error("Missing replacement photo");
    photo = Buffer.from(jpg.contentBase64, "base64");
    writes++;
    return route.fulfill({ status: 201, json: { ok: true, commit: "test" } });
  });
  const other = await context.newPage();
  const room = "/admin/paintings/first-thaw";
  await Promise.all(
    [page, other].map(async (tab) => {
      await stubPreviewRenderer(tab);
      await tab.goto(room);
      await expect(tab.locator("#de-share")).toBeVisible();
    }),
  );
  await page.bringToFront();
  await page.locator("#de-fix").click();
  await page.locator("#pf-whole").click();
  await page.locator("#pf-bright").press("ArrowRight");
  await other.bringToFront();
  await other.locator("#de-replace-file").setInputFiles(dir + "2122x2118.jpg");
  await other.locator("#de-save").click();
  await expect(other).toHaveURL(/\/admin\/?$/, { timeout: 15_000 });
  expect(current).toMatch(/^photoVersion: ".+"$/m);
  await page.bringToFront();
  await page.locator("#pf-done").click();
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText(
    "saved photo has changed",
  );
  expect(writes).toBe(1);
  // The static room still contains the original responsive picture.
  await other.bringToFront();
  await other.route("**/api/suggest", (r) =>
    r.fulfill({ json: { enabled: true } }),
  );
  const pending: import("@playwright/test").Route[] = [];
  await other.route("**/api/photo*", (r) => {
    pending.push(r);
  });
  await other.goto(room);
  await expect.poll(() => pending.length).toBe(1);
  await expect(other.locator("#de-suggest")).toBeHidden();
  await pending[0]?.fulfill({ contentType: "image/jpeg", body: photo });
  await expect(other.locator("#de-suggest")).toBeVisible();
  await expect(other.locator("#de-share")).toBeVisible();
  await expect(other.locator("#photo-wrap img")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  const download = other.waitForEvent("download");
  await other.locator("#de-share-photo").click();
  expect(readFileSync(await (await download).path()).equals(photo)).toBe(true);
});

test("the same photo can be chosen again after a temporary export failure", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  for (const [slug, picker, image] of [
    ["new", "#de-photo", "#de-photo-preview"],
    ["first-thaw", "#de-replace-file", "#photo-wrap img"],
  ] as const) {
    await page.goto("/admin/paintings/" + slug);
    await page.evaluate(() => {
      // Exercise the HTML canvas fallback, including export failures.
      Object.defineProperty(window, "Worker", { value: undefined });
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback) {
        HTMLCanvasElement.prototype.toBlob = original;
        callback(null);
      };
    });
    const file = "tests/fixtures/site/content/paintings/2122x2118.jpg";
    await page.locator(picker).setInputFiles(file);
    await expect(page.locator("#de-status")).toContainText("Export failed");
    await page.locator(picker).setInputFiles(file);
    await expect(page.locator(image).first()).toHaveAttribute("src", /^blob:/);
  }
});

test("edit room replace swaps the framed photo", async ({ page }) => {
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /edit/,
  );
  const frame = page.locator("#photo-wrap img");
  const before = await frame.getAttribute("src");
  expect(before === null || !before.startsWith("blob:")).toBe(true);
  await page
    .locator("#de-replace-file")
    .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
  // The frame shows the new upload as a blob URL. srcset is cleared too,
  // since the browser would otherwise keep showing the old candidate.
  await expect(frame).toHaveAttribute("src", /^blob:/);
  await expect(frame).not.toHaveAttribute("srcset", /./);
  await page.reload();
  await expect(frame).toHaveAttribute("src", /^blob:/);
  // Decode the actual JPEG. A responsive picture can retain a density
  // correction on the element's naturalWidth after switching sources.
  expect(
    await frame.evaluate(async (img: HTMLImageElement) => {
      const bitmap = await createImageBitmap(
        await (await fetch(img.src)).blob(),
      );
      const pixels = [bitmap.width, bitmap.height];
      bitmap.close();
      return pixels;
    }),
  ).toEqual([2122, 2118]);
  // An unreadable second choice cannot silently save the previous image.
  await page.locator("#de-replace-file").setInputFiles({
    name: "broken.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("broken"),
  });
  await page.locator("#de-save").click();
  await expect(page.locator("#de-save")).not.toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(page.locator("#de-status")).toContainText(
    "Choose a photo again before saving",
  );
  await expect(page).toHaveURL(/paintings\/first-thaw$/);
  await expect(page.locator("#de-photo-meta")).toContainText(
    "Showing the previous photo",
  );
  await expect(page.locator("#de-photo-meta")).not.toContainText("2122 ×");
  // Backing up another change after the failed pick must retain the
  // readable replacement, never the corrupt file or the original build.
  await page
    .locator("#de-detail-files")
    .setInputFiles("tests/fixtures/site/content/paintings/1943x1967.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  await page.reload();
  await expect(frame).toHaveAttribute("src", /^blob:/);
  await expect(frame).toHaveAttribute("width", "2122");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
});

test("preview shows the buyer page with the inquiry switched off", async ({
  page,
}) => {
  await page.goto("/admin/preview/first-thaw");
  await expect(page.locator(".preview-banner")).toContainText(
    "this is what buyers see",
  );
  await expect(page.locator(".preview-banner a")).toHaveAttribute(
    "href",
    "/admin/paintings/first-thaw",
  );
  await expect(page.locator("h1")).toHaveText("First Thaw");
  // A preview has no inquiry form.
  await expect(page.locator("#inquiry-form")).toHaveCount(0);
  // Previews are not indexed.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
});

test("unsaved typing survives a refresh, silently", async ({ page }) => {
  await page.clock.install();
  await page.goto("/admin/paintings/new");
  await page.locator("#de-title").fill("Half-typed thaw");
  // Autosave debounces under a second and saves the backup without a toast.
  await expect(page.locator("#de-status")).toBeEmpty();
  await page.clock.fastForward(1000);
  await page.reload();
  await expect(page.locator("#de-title")).toHaveValue("Half-typed thaw");
  await expect(page.locator("#pv-title")).toHaveText("Half-typed thaw");
  await expect(page.locator("#de-status")).toBeEmpty();
});

test("a double tap saves one scheduled draft with its email preference", async ({
  page,
}) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const commits = await prepareDraft(page, "Future Thaw", { hold: held });
  await page.locator("#de-publish-on").fill("2001-01-02");
  await page.locator("#de-save-draft").click();
  await expect(page.locator("#de-status")).toContainText("future date");
  expect(commits).toHaveLength(0);
  await page.locator("#de-publish-on").fill("2999-06-01");
  // The email box waits for that day instead of being dropped.
  await page.locator("#de-notify-email").check();
  const btn = page.locator("#de-save-draft");
  await btn.click();
  await expect(btn).toHaveText("Saving…");
  await expect(btn).toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#de-desc")).not.toBeEditable();
  await expect(page.locator("#de-notify-email")).toBeDisabled();
  await btn.click({ force: true });
  await expect.poll(() => commits.length, { timeout: 15_000 }).toBe(1);
  release();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 25_000 });
  expect(commits).toHaveLength(1);
  const md = committedText(commits[0], "src/content/paintings/future-thaw.md");
  expect(md).toMatch(/^draft: true$/m);
  expect(md).toMatch(/^publishOn: "2999-06-01"$/m);
  expect(md).toMatch(/^alertOnPublish: "email"$/m);
});

test("sharing keeps her custom caption for copying and offers the photo download", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "canShare", { value: undefined });
  });
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-share")).toBeVisible();
  await expect(page.locator("#de-share-send")).toBeHidden();
  // Prefilled with the title, price and page link.
  const words = page.locator("#de-share-text");
  await expect(words).toHaveValue(/New in the gallery: “First Thaw”/);
  await expect(words).toHaveValue(/\$125 CAD/);
  await expect(words).toHaveValue(/barbart\.ca\/q\/178ab337a2010fed/);
  await page.locator("#de-sold").check();
  await expect(page.locator("#photo-wrap .badge.sold")).toBeVisible();
  await expect(words).toHaveValue(/^Sold — “First Thaw”/);
  await expect(words).not.toHaveValue(/CAD/);
  // Changing the title updates the text
  await page.locator("#de-title").fill("Thaw Remix");
  await expect(words).toHaveValue(/“Thaw Remix”/);
  await expect(words).toHaveValue(/barbart\.ca\/q\/178ab337a2010fed/);
  // until the text is edited by hand, after which it stays.
  await words.fill("My own words");
  await page.locator("#de-sold").uncheck();
  await expect(page.locator("#photo-wrap .badge.sold")).toBeHidden();
  await page.locator("#de-title").fill("Thaw Again");
  await expect(words).toHaveValue("My own words");
  await page.locator("#de-share-copy").click();
  await expect(page.locator("#de-share-status")).toHaveText("Copied.");
  const pasted = await page.evaluate(() => navigator.clipboard.readText());
  expect(pasted).toBe("My own words");
  await words.fill("Updated words");
  await expect(page.locator("#de-share-status")).toBeEmpty();
  const download = page.waitForEvent("download");
  await page.locator("#de-share-photo").click();
  expect((await download).suggestedFilename()).toMatch(/\.jpe?g$/i);
});

test("writing helper stays hidden until the server has its key", async ({
  page,
}) => {
  await page.route("**/api/suggest", (route) =>
    route.fulfill({ json: { enabled: false } }),
  );
  await page.goto("/admin/paintings/indigo-tide");
  await expect(page.locator("#de-title")).toBeVisible();
  await expect(page.locator("#de-suggest")).toBeHidden();
});

test("writing helper offers titles and a description she picks from", async ({
  page,
}) => {
  // Use the stacked layout. On desktop, moving between these fields can
  // start the adjacent 3D renderer while we check the helper's busy state.
  await page.setViewportSize({ width: 820, height: 650 });
  let sent: Record<string, unknown> = {};
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/suggest", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { enabled: true } });
    sent = route.request().postDataJSON() as Record<string, unknown>;
    await held;
    return route.fulfill({
      json: {
        titles: ["Night Water", "Winter Hold", "Blue Hollow"],
        description: "Deep indigo moves like night water.",
        alt: "Abstract painting in dark blue.",
      },
    });
  });
  await page.goto("/admin/paintings/indigo-tide");
  await expect(page.locator("#de-suggest")).toBeVisible();
  const desc = await page.locator("#de-desc").inputValue();
  await page.locator("#de-alt").fill("");
  await page.locator("#de-suggest-notes").fill("painted in winter");
  const go = page.locator("#de-suggest-go");
  // Block a second tap while the saved photo downloads. A failed
  // download should allow a retry without asking for another upload.
  const photo = await page
    .locator("#photo-wrap img")
    .evaluate((img: HTMLImageElement) => img.currentSrc || img.src);
  let failDownload: () => void = () => {};
  const download = new Promise<void>((resolve) => (failDownload = resolve));
  await page.route(
    photo,
    async (route) => {
      await download;
      await route.abort();
    },
    { times: 1 },
  );
  await go.click();
  await expect(go).toBeDisabled();
  failDownload();
  await expect(page.locator("#de-suggest-status")).toContainText(
    "couldn’t load the photo",
  );
  expect(sent).toEqual({});
  await go.click();
  // While the helper looks, the button says so and its bar slides.
  await expect(go).toHaveText("Looking at the painting…");
  await expect(go).toHaveAttribute("aria-busy", "true");
  await expect(go).toBeDisabled();
  await expect(page.locator("#de-suggest-status")).toHaveText(
    "This takes about 15 seconds.",
  );
  release();
  await expect(go).toHaveText("Suggest a title and description");
  await expect(go).not.toHaveAttribute("aria-busy");
  await expect(page.locator("#de-suggest-titles button")).toHaveText([
    "Night Water",
    "Winter Hold",
    "Blue Hollow",
  ]);
  // The saved photo went along, shrunk, with her notes and the size.
  expect(String(sent["image"])).toMatch(/^data:image\/jpeg;base64,/);
  expect(sent["notes"]).toBe("painted in winter");
  expect(sent["widthIn"]).toBe(12);
  // Only the empty alt text fills itself; titles and words wait for a tap.
  await expect(page.locator("#de-alt")).toHaveValue(
    "Abstract painting in dark blue.",
  );
  await expect(page.locator("#de-desc")).toHaveValue(desc);
  await page
    .locator("#de-suggest-titles button", { hasText: "Winter Hold" })
    .click();
  await expect(page.locator("#de-title")).toHaveValue("Winter Hold");
  await expect(page.locator("#pv-title")).toHaveText("Winter Hold");
  await page.locator("#de-suggest-use-desc").click();
  await expect(page.locator("#de-desc")).toHaveValue(
    "Deep indigo moves like night water.",
  );
});

test("changing rooms while resizing a photo cancels the writing request", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  const requests: string[] = [];
  await page.route("**/api/suggest", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { enabled: true } });
    requests.push(route.request().postDataJSON().title);
    return route.fulfill({
      json: { titles: ["Idea"], description: "Water", alt: "Teal lines" },
    });
  });
  await page.goto("/admin/paintings/first-thaw");
  await page.evaluate(() => {
    const decode = window.createImageBitmap.bind(window);
    Object.defineProperty(window, "createImageBitmap", {
      configurable: true,
      value: async (file: Blob) => {
        const bitmap = await decode(file);
        document.documentElement.dataset.resizing = "1";
        await new Promise<void>((resolve) => {
          window.addEventListener(
            "resume-resize",
            (event) => {
              event.preventDefault();
              resolve();
            },
            {
              once: true,
            },
          );
        });
        Object.defineProperty(window, "createImageBitmap", { value: decode });
        return bitmap;
      },
    });
  });
  await page.locator("#de-suggest-go").click();
  await expect(page.locator("html")).toHaveAttribute("data-resizing", "1");
  await page.locator(".crumbs a").first().click();
  await expect(page.locator("#edit-list")).toBeAttached();
  await page.locator('a.nav-cta[href="/admin/paintings/new"]').click();
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /^draft\|/,
  );
  await page.locator("#de-title").fill("New painting");
  await page.locator("#de-suggest-notes").fill("For the new photo only");
  // The old resize must still be in flight in this document.
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("resume-resize", { cancelable: true })),
    ),
  ).toBe(false);
  await page
    .locator("#de-photo")
    .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
  await page.locator("#de-suggest-go").click();
  await expect(page.locator("#de-suggest-out")).toBeVisible();
  expect(requests).toEqual(["New painting"]);
});

test("switching photos discards late suggestions and keeps hand-written alt text", async ({
  page,
}) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/suggest", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { enabled: true } });
    await held;
    return route.fulfill({
      json: {
        titles: ["Snowmelt"],
        description: "Snow on water.",
        alt: "White shapes and a rust circle.",
      },
    });
  });
  await prepareDraft(page, "Night Reeds");
  const go = page.locator("#de-suggest-go");
  const alt = page.locator("#de-alt");
  const photo = page.locator("#de-photo");
  const sent = page.waitForRequest(
    (req) => req.url().endsWith("/api/suggest") && req.method() === "POST",
  );
  await go.click();
  await sent;
  await photo.setInputFiles(
    "tests/fixtures/site/content/paintings/2122x2118.jpg",
  );
  // The replacement needn't wait for the previous helper request to finish.
  await expect(go).toBeEnabled();
  release();
  await expect(page.locator("#de-suggest-out")).toBeHidden();
  await expect(alt).toHaveValue("");
  await go.click();
  await expect(alt).toHaveValue("White shapes and a rust circle.");
  // Restored suggestions still belong to that image after a reload.
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("studio-autosave-v1|draft||")),
    )
    .toContain("White shapes and a rust circle.");
  await page.reload();
  await expect(alt).toHaveValue("White shapes and a rust circle.");
  await photo.setInputFiles(
    "tests/fixtures/site/content/paintings/1943x1967.jpg",
  );
  await expect(alt).toHaveValue("");
  await go.click();
  await expect(alt).toHaveValue("White shapes and a rust circle.");
  await alt.fill("My own words.");
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("studio-autosave-v1|draft||")),
    )
    .toContain("My own words.");
  await page.reload();
  await photo.setInputFiles(
    "tests/fixtures/site/content/paintings/2122x2118.jpg",
  );
  await expect(page.locator("#de-suggest-out")).toBeHidden();
  await expect(alt).toHaveValue("My own words.");
});

test("a save still goes through when translation is down", async ({ page }) => {
  await page.route("**/api/translate", (route) =>
    route.fulfill({ status: 502, json: { error: "down" } }),
  );
  const commits = await prepareDraft(page, "Quiet Check");
  page.on("dialog", (dialog) => void dialog.accept());
  await page.locator("#de-publish").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 25_000 });
  const committed = commits.flatMap(({ files }) =>
    files.map((file) => file.path),
  );
  expect(committed).toContain("src/content/paintings/quiet-check.md");
  expect(committed.some((p) => p.includes("translations"))).toBe(false);
});

test("crop & adjust finds the painting on the wall and straightens it", async ({
  page,
}) => {
  const commits = await captureDraft(page);
  await stubPreviewRenderer(page);
  await page.goto("/admin/paintings/new");
  await page.locator("#de-title").fill("Square Study");
  await page.locator("#de-price").fill("100");
  // A 1200 × 1600 phone photo: beige wall, a tilted dark painting.
  await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 1600;
    const ctx = c.getContext("2d");
    if (ctx === null) throw new Error("no canvas");
    ctx.fillStyle = "#d6cec0";
    ctx.fillRect(0, 0, 1200, 1600);
    ctx.fillStyle = "#2f4a6a";
    ctx.beginPath();
    ctx.moveTo(250, 300);
    ctx.lineTo(950, 340);
    ctx.lineTo(930, 1100);
    ctx.lineTo(270, 1080);
    ctx.closePath();
    ctx.fill();
    const blob = await new Promise<Blob | null>((r) =>
      c.toBlob(r, "image/jpeg", 0.9),
    );
    if (blob === null) throw new Error("no blob");
    const input = document.getElementById("de-photo");
    if (!(input instanceof HTMLInputElement)) throw new Error("no input");
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "wall.jpg", { type: "image/jpeg" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.locator("#de-photo-meta")).toContainText("1200 × 1600");
  await page.locator("#de-fix").click();
  const dialog = page.locator("#photo-fix");
  await expect(dialog).toBeVisible();
  await expect(page.locator("#pf-hint")).toContainText("Found the edges");
  // Cancel leaves the photo as it was.
  await page.locator("#pf-cancel").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#de-photo-meta")).toContainText("1200 × 1600");
  // Choosing the whole photo should stick when she reopens to adjust it.
  await page.locator("#de-fix").click();
  await page.locator("#pf-whole").click();
  const whole = (await page.locator("#pf-edge").getAttribute("points")) ?? "";
  await page.locator("#pf-done").click();
  await page.locator("#de-fix").click();
  await expect(page.locator("#pf-edge")).toHaveAttribute("points", whole);
  // Find edges still crops to the painting: about 690 × 760 px.
  await page.locator("#pf-find").click();
  await page.locator("#pf-done").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#de-photo-meta")).toContainText(
    /^\d{3} × \d{3} px/,
  );
  const meta = (await page.locator("#de-photo-meta").textContent()) ?? "";
  const [w, h] = (meta.match(/(\d+) × (\d+)/) ?? []).slice(1).map(Number);
  expect(w).toBeGreaterThan(650);
  expect(w).toBeLessThan(730);
  expect(h).toBeGreaterThan(720);
  expect(h).toBeLessThan(800);
  // Her measured size sets the shape: 24 × 24 in makes it square.
  await page.locator("#de-w").fill("24");
  await page.locator("#de-h").fill("24");
  await page.locator("#de-d").fill("1");
  await page.locator("#de-save-draft").click();
  expect(await savedSize(commits)).toEqual([h, h]);
});

test("a save stops when the other paintings can't be checked", async ({
  page,
}) => {
  const reports: string[] = [];
  await page.route("**/api/log", async (route) => {
    reports.push(String(route.request().postDataJSON()?.event));
    await route.fulfill({ status: 204 });
  });
  const commits = await prepareDraft(page, "Blind Save", { listing: null });
  await page.locator("#de-save-draft").click();
  // Saving blind could overwrite a painting of the same name.
  await expect(page.locator("#de-status")).toContainText(
    "Couldn't check your other paintings just now, so nothing was saved.",
  );
  expect(commits).toHaveLength(0);
  // Agents see what happened and what she was told.
  await expect.poll(() => reports).toContain("studio.list_failed");
  expect(reports).toContain("studio.shown");
});

test("a save keeps git's newer values for the fields she didn't touch", async ({
  browser,
}) => {
  // The page was built before her last save and a sale: git now has a new
  // price, a new description and sold: true. She changes only the medium.
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const page = await authed.newPage();
  const fixture = readFileSync(
    "tests/fixtures/site/content/paintings/1943x1967.md",
    "utf8",
  );
  const newer = fixture
    .replace("price: 125.00", "price: 180.00")
    .replace("sold: false", 'sold: true\nsoldSession: "cs_live_1"')
    .replace(/\n---\n\n[\s\S]*$/, "\n---\n\nHer newer words.\n");
  let saved = "";
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await stubPreviewRenderer(page);
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      await hold;
      await route.fulfill({ json: { content: newer } });
    } else if (req.method() === "PUT") {
      await route.fulfill({ json: { files: [] } });
    } else if (req.method() === "POST") {
      const body = req.postDataJSON() as {
        expected: Record<string, string>;
        files?: Array<{ path: string; contentBase64: string }>;
      };
      const md = (body.files ?? []).find((f) => f.path.endsWith(".md"));
      if (md) expect(body.expected[md.path]).toBe(newer);
      saved =
        md === undefined
          ? ""
          : Buffer.from(md.contentBase64, "base64").toString();
      await route.fulfill({ json: { ok: true, commit: "test" }, status: 201 });
    } else {
      await route.continue();
    }
  });
  await page.route("**/api/translate", (route) =>
    route.fulfill({ json: { langs: {} } }),
  );
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /edit/,
  );
  await expect(page.locator("#de-load-status")).toHaveText(
    "Checking the saved painting…",
  );
  await expect(page.locator("#de-save")).toBeDisabled();
  // Only the deployed values are available until the file arrives.
  await expect(page.locator("#de-share")).toBeHidden();
  await page.locator("#de-medium").fill("Acrylic on canvas");
  release();
  await expect(page.locator("#de-share")).toBeVisible();
  await expect(page.locator("#de-price")).toHaveValue("180");
  await expect(page.locator("#de-sold")).toBeChecked();
  await expect(page.locator("#photo-wrap .badge.sold")).toBeVisible();
  await expect(page.locator("#de-desc")).toHaveValue("Her newer words.");
  await expect(page.locator("#de-medium")).toHaveValue("Acrylic on canvas");
  await expect(page.locator("#de-share-text")).toHaveValue(
    /^Sold — “First Thaw”/,
  );
  await expect(page.locator("#de-share-text")).not.toHaveValue(/CAD/);
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 25_000 });
  expect(saved).toMatch(/^medium: "Acrylic on canvas"$/m);
  expect(saved).toMatch(/^price: 180\.00$/m);
  expect(saved).toMatch(/^sold: true$/m);
  expect(saved).toMatch(/^soldSession: "cs_live_1"$/m);
  expect(saved).toMatch(/\n---\n\nHer newer words\.\n$/);
  await authed.close();
});

test("reload a failed painting read without losing edits and lock the room while trashing", async ({
  page,
}) => {
  await stubPreviewRenderer(page);
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  let reads = 0;
  let writes = 0;
  let release = () => {};
  const pending = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/commit*", async (r) => {
    if (r.request().method() === "GET") {
      if (++reads === 1)
        return r.fulfill({ status: 503, json: { error: "Temporary outage" } });
      return r.fulfill({ json: { content: paintingFiles["1943x1967.md"] } });
    }
    writes++;
    await pending;
    return r.fulfill({ status: 409, json: { error: "Changed elsewhere" } });
  });
  await page.clock.install();
  await page.goto("/admin/paintings/first-thaw");
  const save = page.locator("#de-save");
  const price = page.locator("#de-price");
  await expect(save).toHaveText("Retry loading");
  await expect(page.locator("#de-load-status")).toContainText("Retry loading");
  await price.fill("299");
  await expect(page.locator("#de-visibility")).toBeDisabled();
  // A failed read must never offer the smaller web copy for editing.
  const crop = page.locator("#de-fix");
  await crop.click();
  await expect(page.locator("#de-status")).toContainText("Retry loading");
  await expect(page.locator("#photo-fix")).toBeHidden();
  await save.click();
  await expect(page.locator("#de-load-status")).toBeEmpty();
  await expect(page.locator("#de-del")).toBeEnabled();
  await page.route("**/api/photo*", (r) =>
    r.fulfill({
      path: "tests/fixtures/site/content/paintings/1943x1967.jpg",
    }),
  );
  await crop.click();
  await page.locator("#pf-bright").press("ArrowRight");
  await page.locator("#pf-reset").click();
  await page.locator("#pf-done").click();
  // Resetting before applying leaves the original responsive photo intact.
  await expect(crop).not.toHaveAttribute("data-busy", "");
  await expect(page.locator("#photo-wrap img")).not.toHaveAttribute(
    "src",
    /^blob:/,
  );
  await expect(price).toHaveValue("299");
  expect(writes).toBe(0);
  await page.locator("#de-del").click();
  await page.clock.fastForward(4000);
  await page.locator("#de-confirm-yes").click();
  try {
    await expect.poll(() => writes).toBe(1);
    await expect(price).not.toBeEditable();
    await expect(save).toBeDisabled();
    await expect(page.locator("#de-visibility")).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.locator("#de-status")).toContainText("Changed elsewhere");
  await expect(price).toBeEditable();
  await expect(price).toHaveValue("299");
  await expect(page.locator("#de-del")).toBeEnabled();
});

test("a second tab's save leaves the first tab's recovery copy intact", async ({
  page,
  context,
}) => {
  const room = "/admin/paintings/first-thaw";
  const file = await sharedPainting(context);
  const other = await context.newPage();
  await Promise.all(
    [page, other].map(async (tab) => {
      await tab.goto(room);
      await expect(tab.locator("#de-save")).toBeEnabled();
    }),
  );
  await page.bringToFront();
  await page.locator("#de-desc").fill("The river at dawn");
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(localStorage)))
    .toContain("The river at dawn");
  await other.bringToFront();
  await other.locator("#de-price").fill("300");
  await other.locator("#de-save").click();
  await expect.poll(() => file.content).toContain("price: 300.00");
  await expect(other).toHaveURL(/\/admin\/?$/);
  await page.close();
  const reopened = await context.newPage();
  reopened.once("dialog", (d) => d.accept());
  await reopened.goto(room);
  await expect(reopened.locator("#de-desc")).toHaveValue("The river at dawn");
  await expect(reopened.locator("#de-price")).toHaveValue("300");
});

test("suggested alt text follows the saved photo through another tab's replacement", async ({
  page,
}) => {
  let content = paintingFiles["1943x1967.md"]!.replace(/^alt: .*$/m, 'alt: ""');
  let writes = 0;
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await page.route("**/api/commit*", (r) => {
    if (r.request().method() === "POST") writes++;
    return r.fulfill({ json: { content } });
  });
  await page.route("**/api/photo*", (r) =>
    r.fulfill({
      path: "tests/fixtures/site/content/paintings/2122x2118.jpg",
      contentType: "image/jpeg",
    }),
  );
  await page.route("**/api/suggest", (r) =>
    r.fulfill({
      json:
        r.request().method() === "GET"
          ? { enabled: true }
          : {
              titles: ["Title"],
              description: "First version",
              alt: "Old photo",
            },
    }),
  );
  await page.goto("/admin/paintings/first-thaw");
  await page.locator("#de-suggest-go").click();
  await expect(page.locator("#de-alt")).toHaveValue("Old photo");
  content = content.replace("sold: false", 'sold: false\nphotoVersion: "new"');
  await page.locator("#de-price").fill("350");
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText("photo changed");
  expect(writes).toBe(0);
  await page.reload();
  await expect(page.locator("#de-del")).toBeEnabled();
  await expect(page.locator("#de-alt")).toHaveValue("");
  await expect(page.locator("#de-price")).toHaveValue("350");
});

test("a removed close-up stays removed after two lost upload replies", async ({
  page,
}) => {
  await prepareDraft(page, "Copper River");
  const path = "src/content/paintings/copper-river.md";
  let saved = "";
  let writes = 0;
  let removed: string[] = [];
  await page.route("**/api/commit*", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      writes++;
      saved = committedText(req.postDataJSON(), path);
      if (writes < 3) return r.abort();
      removed = req.postDataJSON().delete;
      return r.fulfill({ status: 201, json: { ok: true, commit: "saved" } });
    }
    if (
      req.method() !== "GET" ||
      new URL(req.url()).searchParams.get("path") !== path
    )
      return r.fallback();
    return writes === 1 && offline
      ? r.fulfill({ status: 503, json: { error: "Offline" } })
      : r.fulfill({ json: { content: saved } });
  });
  let offline = true;
  const save = page.locator("#de-save-draft");
  await save.click();
  await expect(page.locator("#de-status")).toContainText("Offline");
  offline = false;
  await page.reload();
  await page
    .locator("#de-detail-files")
    .setInputFiles("tests/fixtures/site/content/paintings/2122x2118.jpg");
  await expect(page.locator("#de-detail-count")).toHaveText("1 of 9");
  page.on("dialog", (d) => d.accept());
  await save.click();
  await expect.poll(() => writes).toBe(2);
  const name = saved.match(/detail-[a-f0-9-]+\.jpg/)?.[0];
  expect(name).toBeTruthy();
  await page.locator("#de-detail-list button").click();
  await expect(page.locator("#de-detail-count")).toHaveText("0 of 9");
  await save.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(saved).not.toContain("detailPhotos:");
  expect(removed).toEqual(["src/content/paintings/" + name]);
});
