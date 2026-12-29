import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parsePainting } from "../src/lib/painting-edit";
import { assertGlb, assertUsdz } from "./model-checks";
import { paintingFiles, stubPreviewRenderer } from "./painting-fixtures";

/**
 * Editing W/H/D in a painting's studio room rebuilds the AR models from the
 * repo photo in the same commit. The commit POST is intercepted and its
 * payload asserted, so nothing is published. Saving redirects to /admin, so
 * assertions run after the redirect.
 */

// Match the other studio tests. WebKit can bypass the mocked commit API
// once a service worker controls the page. Gallery tests exercise the worker.
test.use({ serviceWorkers: "block" });

const firstThaw = {
  stem: "1943x1967",
  photo: "1943x1967.jpg",
  title: "First Thaw",
  slug: "first-thaw",
};
const winterLight = {
  stem: "winter-light",
  photo: "2510x2478.jpg",
  title: "Winter Light",
  slug: "winter-light",
};

interface PostedFile {
  path: string;
  contentBase64: string;
}
interface Posted {
  message: string;
  files: PostedFile[];
  delete?: string[];
}

const firstThawModels = [
  "public/models/1943x1967.glb",
  "public/models/1943x1967.usdz",
];

function mdBody(posted: Posted | null, path: string): string {
  const file = posted?.files.find((f) => f.path === path);
  expect(file).toBeDefined();
  return Buffer.from(file?.contentBase64 ?? "", "base64").toString("utf8");
}

/** Serve API reads locally and capture commits. */
async function stubApi(
  page: Page,
  { stem, photo }: { stem: string; photo: string },
) {
  const name = `${stem}.md`;
  const mdPath = `src/content/paintings/${name}`;
  let localMd = paintingFiles[name];
  if (!localMd) throw new Error(`Missing fixture ${name}`);
  const localJpg = readFileSync(
    new URL(`./fixtures/site/content/paintings/${photo}`, import.meta.url),
  );
  // Save the real model files without rendering a second copy on screen.
  await stubPreviewRenderer(page);
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  let posted: Posted | null = null;
  await page.route("**/api/commit*", async (route) => {
    const method = route.request().method();
    if (method === "POST") {
      posted = route.request().postDataJSON() as Posted;
      localMd = mdBody(posted, mdPath);
      await route.fulfill({ json: { ok: true, commit: "test" }, status: 201 });
    } else if (method === "PUT") {
      await route.fulfill({ json: { files: [name] } });
    } else if (route.request().url().includes("path=")) {
      await route.fulfill({ json: { content: localMd } });
    } else {
      await route.fulfill({ json: { announcement: "" } });
    }
  });
  await page.route("**/api/photo*", async (route) => {
    const path = new URL(route.request().url()).searchParams.get("path");
    if (path !== `src/content/paintings/${photo}`)
      return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: "image/jpeg", body: localJpg });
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
  return { posted: () => posted, mdPath };
}

for (const [action, painting] of [
  ["editing dimensions", firstThaw],
  ["adding measurements after publishing", winterLight],
] as const) {
  test(`${action} from the dashboard rebuilds both models and returns home`, async ({
    page,
  }) => {
    const { slug, stem, title, photo } = painting;
    const api = await stubApi(page, painting);
    const { mdPath } = api;
    await page.goto("/admin");
    await page
      .locator(`#edit-list a.row-edit[href="/admin/paintings/${slug}"]`)
      .click();
    await expect(page.locator("#main")).toHaveAttribute(
      "data-studio-wired",
      `edit|${slug}|${mdPath}`,
    );
    await expect(page.locator("#de-title")).toHaveValue(title);
    if (painting === winterLight) {
      await expect(page.locator("#de-w")).toHaveValue("");
      await expect(page.locator("#de-h")).toHaveValue("");
      await page.locator("#de-h").fill("14");
    }
    await page.locator("#de-w").fill("21");
    await page.locator("#de-save").click();
    await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });

    await expect(page.locator("#admin-status")).toContainText(
      `Saved "${title}"`,
    );
    const posted = api.posted();
    expect(posted?.message).toBe(`Edit painting: ${title}`);
    expect(posted?.delete).toBeUndefined();
    const paths = [`public/models/${stem}.glb`, `public/models/${stem}.usdz`];
    expect(posted?.files.map((f) => f.path).sort()).toEqual(
      [mdPath, ...paths].sort(),
    );
    const saved = parsePainting(mdBody(posted, mdPath));
    if (!saved) throw new Error("Missing saved painting");
    expect(saved).toMatchObject({
      widthIn: "21",
      heightIn: painting === winterLight ? "14" : "12",
      depthIn: painting === winterLight ? "" : "1",
      image: photo,
      modelGlb: `/models/${stem}.glb`,
      modelUsdz: `/models/${stem}.usdz`,
    });
    for (const modelPath of paths) {
      const blob = posted?.files.find((f) => f.path === modelPath);
      const bytes = Buffer.from(blob?.contentBase64 ?? "", "base64");
      if (modelPath.endsWith(".glb")) assertGlb(bytes, saved);
      else assertUsdz(bytes);
    }
  });
}

test("studio room save without dimension changes commits only the .md", async ({
  page,
}) => {
  const api = await stubApi(page, firstThaw);

  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /^edit\|first-thaw\|/,
  );
  await expect(page.locator("#de-title")).toHaveValue("First Thaw", {
    timeout: 15_000,
  });
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });

  const posted = api.posted();
  expect(posted?.files.map((f) => f.path)).toEqual([api.mdPath]);
});

test("clearing a saved size removes the measurements and models without fetching the photo", async ({
  page,
}) => {
  const api = await stubApi(page, firstThaw);
  const photos: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/photo?")) photos.push(request.url());
  });
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /^edit\|first-thaw\|/,
  );
  await page.locator("#de-w").fill("0");
  await page.locator("#de-save").click();
  await expect(page.locator("#de-status")).toContainText(
    "positive measurement",
  );
  expect(api.posted()).toBeNull();
  for (const id of ["de-w", "de-h", "de-d"])
    await page.locator("#" + id).fill("");
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  expect(photos).toEqual([]);
  expect(api.posted()?.delete).toEqual(firstThawModels);
  expect(api.posted()?.files.map((f) => f.path)).toEqual([api.mdPath]);
  const md = mdBody(api.posted(), api.mdPath);
  expect(md).not.toMatch(/^(widthIn|heightIn|depthIn|modelGlb|modelUsdz):/m);
  expect(parsePainting(md)?.image).toBe(firstThaw.photo);
  // Reopening during the rebuild must not load the previous 12-inch model.
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#de-w")).toHaveValue("");
  await expect(page.locator("#ar-stage")).toBeHidden();
  await expect(page.locator("#de-ar-waiting")).toContainText(
    "Add width and height",
  );
});

test("a failed resize hides stale models and a plain save retries with the latest dimensions", async ({
  page,
}) => {
  const api = await stubApi(page, firstThaw);
  await page.route("**/api/photo*", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  const open = async () => {
    await page.goto("/admin/paintings/first-thaw");
    await expect(page.locator("#main")).toHaveAttribute(
      "data-studio-wired",
      /^edit\|first-thaw\|/,
    );
  };
  await open();
  await page.locator("#de-w").fill("21");
  await page.locator("#de-d").fill("");
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.locator("#admin-status")).toContainText(
    "save again to retry",
  );
  const failed = api.posted();
  expect(failed?.delete).toEqual(firstThawModels);
  expect(failed?.files.map((f) => f.path)).toEqual([api.mdPath]);
  const md = mdBody(failed, api.mdPath);
  expect(md).not.toMatch(/^(modelGlb|modelUsdz|depthIn):/m);
  const size = { widthIn: "21", heightIn: "12", depthIn: "" };
  expect(parsePainting(md)).toMatchObject(size);

  // The deployed page still has 12 and 1, but the editor reads the saved size.
  await open();
  await expect(page.locator("#de-w")).toHaveValue(size.widthIn);
  await expect(page.locator("#de-d")).toHaveValue(size.depthIn);
  await expect(page.locator("#ar-stage")).toBeHidden();
  await expect(page.locator("#de-ar-waiting")).toContainText(
    "try building it again",
  );
  await page.locator("#de-save").click();
  await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 30_000 });
  const retried = api.posted();
  const saved = parsePainting(mdBody(retried, api.mdPath));
  expect(saved).toMatchObject({
    ...size,
    modelGlb: "/models/1943x1967.glb",
    modelUsdz: "/models/1943x1967.usdz",
  });
  const file = (ext: string) =>
    Buffer.from(
      retried?.files.find((f) => f.path.endsWith(ext))?.contentBase64 ?? "",
      "base64",
    );
  assertGlb(file(".glb"), size);
  assertUsdz(file(".usdz"));
});
