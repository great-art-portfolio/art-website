import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { paintingFiles, stubPreviewRenderer } from "./painting-fixtures";

/**
 * Editing W/H/D in a painting's studio room rebuilds the AR models from the
 * repo photo in the same commit. The commit POST is intercepted and its
 * payload asserted, so nothing is published. Saving redirects to /admin, so
 * assertions run after the redirect.
 */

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
}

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
  const localMd = paintingFiles[name];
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
  const mdPath = `src/content/paintings/${name}`;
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
    const paths = [`public/models/${stem}.glb`, `public/models/${stem}.usdz`];
    expect(posted?.files.map((f) => f.path).sort()).toEqual(
      [mdPath, ...paths].sort(),
    );
    const md = mdBody(posted, mdPath);
    expect(md).toMatch(/^widthIn: 21$/m);
    if (painting === winterLight) expect(md).toMatch(/^heightIn: 14$/m);
    expect(md).toContain(`image: "${photo}"`);
    expect(md).toContain(`modelGlb: "/models/${stem}.glb"`);
    expect(md).toContain(`modelUsdz: "/models/${stem}.usdz"`);
    for (const modelPath of paths) {
      const blob = posted?.files.find((f) => f.path === modelPath);
      const bytes = Buffer.from(blob?.contentBase64 ?? "", "base64");
      expect(bytes.length).toBeGreaterThan(10_000);
      if (modelPath.endsWith(".glb")) {
        expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
      } else {
        const scene = unzipSync(bytes)["model.usda"];
        if (!scene) throw new Error("Missing Quick Look scene");
        expect(strFromU8(scene)).not.toMatch(
          /preliminary:(?:anchoring|planeAnchoring):/,
        );
      }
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
