import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, strFromU8 } from "fflate";

/**
 * Editing W/H/D in a painting's studio room rebuilds the AR models from the
 * repo photo in the same commit. The commit POST is intercepted and its
 * payload asserted, so nothing is published. Saving redirects to /admin, so
 * assertions run after the redirect.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const mdPath = "src/content/paintings/1943x1967.md";
// The e2e site is built from these fixtures (scripts/build-e2e.mjs).
const fixtures = join(repoRoot, "tests", "fixtures", "site", "content");
const localMd = readFileSync(
  join(fixtures, "paintings", "1943x1967.md"),
  "utf8",
);
const localJpg = readFileSync(join(fixtures, "paintings", "1943x1967.jpg"));

interface PostedFile {
  path: string;
  contentBase64: string;
}
interface Posted {
  message: string;
  files: PostedFile[];
}

function mdBody(posted: Posted | null, path: string): string {
  const file = posted?.files.find((f) => f.path === path);
  expect(file).toBeDefined();
  return Buffer.from(file?.contentBase64 ?? "", "base64").toString("utf8");
}

async function authedPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  return context.newPage();
}

/** Serve API reads locally and capture commits. */
async function stubApi(page: Page): Promise<{ posted: () => Posted | null }> {
  let posted: Posted | null = null;
  await page.route("**/api/commit*", async (route) => {
    const method = route.request().method();
    if (method === "POST") {
      posted = route.request().postDataJSON() as Posted;
      await route.fulfill({ json: { ok: true, commit: "test" }, status: 201 });
    } else if (method === "PUT") {
      await route.fulfill({ json: { files: ["1943x1967.md"] } });
    } else if (route.request().url().includes("path=")) {
      await route.fulfill({ json: { content: localMd } });
    } else {
      await route.fulfill({ json: { announcement: "" } });
    }
  });
  await page.route("**/api/photo*", async (route) => {
    await route.fulfill({ contentType: "image/jpeg", body: localJpg });
  });
  await page.route("**/api/status", async (route) => {
    await route.fulfill({
      json: {
        stripe: false,
        shippo: false,
        socialPost: false,
        email: false,
        push: false,
      },
    });
  });
  return { posted: () => posted };
}

test("studio room dimension fix rebuilds AR in the same commit", async ({
  browser,
}) => {
  const page = await authedPage(browser);
  const api = await stubApi(page);

  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-title")).toHaveValue("First Thaw", {
    timeout: 15_000,
  });
  await page.locator("#de-w").fill("21");
  await page.locator("#de-save").click();
  // Saving returns to the dashboard. The payload shows the rebuild happened.
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });

  const posted = api.posted();
  expect(posted?.message).toBe("Edit painting: First Thaw");
  expect(posted?.files.map((f) => f.path).sort()).toEqual(
    [
      mdPath,
      "public/models/1943x1967.glb",
      "public/models/1943x1967.usdz",
    ].sort(),
  );
  const md = mdBody(posted, mdPath);
  expect(md).toMatch(/^widthIn: 21$/m);
  expect(md).toMatch(/^modelGlb: "\/models\/1943x1967\.glb"$/m);
  for (const modelPath of [
    "public/models/1943x1967.glb",
    "public/models/1943x1967.usdz",
  ]) {
    const blob = posted?.files.find((f) => f.path === modelPath);
    expect((blob?.contentBase64.length ?? 0) > 10_000).toBe(true);
    if (modelPath.endsWith(".usdz")) {
      const bytes = Buffer.from(blob?.contentBase64 ?? "", "base64");
      const scene = unzipSync(bytes)["model.usda"];
      if (!scene) throw new Error("Missing Quick Look scene");
      expect(strFromU8(scene)).not.toMatch(
        /preliminary:(?:anchoring|planeAnchoring):/,
      );
    }
  }
  await page.context().close();
});

test("studio room save without dimension changes commits only the .md", async ({
  browser,
}) => {
  const page = await authedPage(browser);
  const api = await stubApi(page);

  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-title")).toHaveValue("First Thaw", {
    timeout: 15_000,
  });
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });

  const posted = api.posted();
  expect(posted?.files.map((f) => f.path)).toEqual([mdPath]);
  await page.context().close();
});

test("dashboard row opens the studio room, which saves home", async ({
  browser,
}) => {
  const page = await authedPage(browser);
  const api = await stubApi(page);

  await page.goto("/admin");
  const row = page.locator("#edit-list li.row-card", {
    hasText: "First Thaw",
  });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.locator('a[href="/admin/paintings/first-thaw"]').click();
  await expect(page.locator("#de-w")).toBeVisible({ timeout: 15_000 });
  await page.locator("#de-w").fill("22");
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });
  await expect(page.locator("#admin-status")).toContainText(
    'Saved "First Thaw" — live in a few minutes.',
    {
      timeout: 30_000,
    },
  );

  const posted = api.posted();
  expect(posted?.files.map((f) => f.path).sort()).toEqual(
    [
      mdPath,
      "public/models/1943x1967.glb",
      "public/models/1943x1967.usdz",
    ].sort(),
  );
  expect(mdBody(posted, mdPath)).toMatch(/^widthIn: 22$/m);
  await page.context().close();
});
