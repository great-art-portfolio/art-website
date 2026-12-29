import { expect, test, type Page, type Route } from "@playwright/test";
import {
  drafts,
  fillDraft,
  paintingFiles,
  published as paintings,
} from "./painting-fixtures";

/** Admin studio flows starting from /admin. Live deletes are only tested up
 * to the confirm step. Dev-list deletes run fully against an in-memory
 * copy. */

// Each case has its own browser context and mocks. Let the existing
// worker pool distribute the long confirmation and animation checks.
test.describe.configure({ mode: "parallel" });
// WebKit can send saves past the route mocks once the service worker takes
// control. The real worker skips studio/API requests. Gallery tests cover it.
test.use({ serviceWorkers: "block" });

/**
 * Stateful commit stub. Commits rewrite files and deletes remove them, so
 * trash, restore, empty, and auto-clear read back their own writes like the
 * real backend.
 */
async function stubPaintingFiles(
  page: Page,
  initial: Record<string, string> = paintingFiles,
): Promise<{
  files: Record<string, string>;
  commits: () => Array<{ message: string; blobs: string[] }>;
  destroys: () => Array<{ message: string; paths: string[] }>;
}> {
  const files = { ...initial };
  const commits: Array<{ message: string; blobs: string[] }> = [];
  const destroys: Array<{ message: string; paths: string[] }> = [];
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    if (req.method() === "PUT") {
      return route.fulfill({ json: { files: Object.keys(files) } });
    }
    if (req.method() === "GET") {
      const name =
        (new URL(req.url()).searchParams.get("path") ?? "").split("/").pop() ??
        "";
      const content = files[name];
      if (content === undefined)
        return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: { content } });
    }
    if (req.method() === "POST") {
      const body = req.postDataJSON() as {
        message?: string;
        files?: Array<{ path: string; contentBase64: string }>;
        delete?: string[];
      } | null;
      for (const f of body?.files ?? []) {
        files[f.path.split("/").pop() ?? ""] = Buffer.from(
          f.contentBase64,
          "base64",
        ).toString("utf8");
      }
      for (const p of body?.delete ?? []) {
        delete files[p.split("/").pop() ?? ""];
      }
      if ((body?.delete ?? []).length > 0) {
        destroys.push({
          message: body?.message ?? "",
          paths: body?.delete ?? [],
        });
      } else {
        commits.push({
          message: body?.message ?? "",
          blobs: (body?.files ?? []).map((f) =>
            Buffer.from(f.contentBase64, "base64").toString("utf8"),
          ),
        });
      }
      return route.fulfill({ status: 201, json: { ok: true, commit: "test" } });
    }
    return route.continue();
  });
  await page.route("**/api/analytics*", async (route) =>
    route.fulfill({ json: { views: [], unconfigured: false } }),
  );
  return { files, commits: () => commits, destroys: () => destroys };
}

/** Minimal stub frontmatter. `extra` appends lines such as trash flags. */
function stubMd(title: string, extra = "", sold = false): string {
  return (
    `---\ntitle: "${title}"\nprice: 100\nsold: ${sold}\n` +
    `${extra}---\n\nBody.\n`
  );
}

test("a replaced photo refreshes on the dashboard when its build arrives", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await stubPaintingFiles(page, {
    "1943x1967.md": paintingFiles["1943x1967.md"]!.replace(
      "sold: false",
      'sold: false\nphotoVersion: "replacement"',
    ),
  });
  await page.clock.install();
  await page.goto("/admin");
  const row = page.locator(".row-card");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".row-edit")).toBeVisible();
  await expect(row.locator("img.thumb")).toHaveCount(0);
  const next = await page.evaluate(() => {
    const rows = JSON.parse(
      document.getElementById("local-collection")?.textContent ?? "[]",
    );
    const painting = rows.find(
      (r: { slug: string }) => r.slug === "first-thaw",
    );
    return JSON.stringify([
      { ...painting, photoVersion: "replacement", image: "/new-photo.jpg" },
    ]);
  });
  await page.route("**/admin", (r) =>
    r.fulfill({
      contentType: "text/html",
      body:
        '<script type="application/json" id="local-collection">' +
        next +
        "</script>",
    }),
  );
  await page.clock.fastForward(11_000);
  await expect(row.locator("img.thumb")).toHaveAttribute(
    "src",
    "/new-photo.jpg",
  );
});

test("a rename and a later photo can arrive in the same deployment", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const file = "1943x1967.md";
  const renamed = paintingFiles[file]!.replace("First Thaw", "First Melt");
  const { files, commits } = await stubPaintingFiles(page, { [file]: renamed });
  await page.clock.install();
  await page.goto("/admin");
  const row = page.locator(".row-card", { hasText: /First Melt|Last Melt/ });
  await expect(row).toContainText("Preparing the page");
  const original = await page.evaluate(() =>
    JSON.parse(
      document.getElementById("local-collection")?.textContent ?? "[]",
    ).find((r: { slug: string }) => r.slug === "first-thaw"),
  );
  // Another tab replaces the photo after this dashboard has read the file.
  files[file] = renamed
    .replace("First Melt", "Last Melt")
    .replace("sold: false", 'sold: false\nphotoVersion: "second"');
  const next = {
    ...original,
    slug: "last-melt",
    title: "Last Melt",
    photoVersion: "second",
    image: "/second.jpg",
  };
  let deployed = { ...next, uploadId: "different-work" };
  await page.route("**/admin", (route) =>
    route.fulfill({
      contentType: "text/html",
      body:
        '<script type="application/json" id="local-collection">' +
        JSON.stringify([deployed]) +
        "</script>",
    }),
  );
  const poll = async () => {
    const response = page.waitForResponse("**/admin");
    await page.clock.fastForward(11000);
    await (await response).finished();
  };
  await poll();
  await expect(row.locator(".row-edit")).toHaveCount(0);
  // The intermediate rename never deploys, and the first recheck fails.
  deployed = next;
  const failed = page.waitForResponse(
    (r) => r.url().includes("/api/commit?") && r.status() === 503,
  );
  await page.route(
    "**/api/commit?*1943x1967.md",
    (r) => r.fulfill({ status: 503, json: { error: "Unavailable" } }),
    { times: 1 },
  );
  await poll();
  await failed;
  await expect(row.locator(".row-edit")).toHaveCount(0);
  await poll();
  await expect(row.locator(".row-edit")).toHaveAttribute(
    "href",
    "/admin/paintings/last-melt",
  );
  await expect(row.locator("img.thumb")).toHaveAttribute("src", "/second.jpg");
  expect(commits()).toHaveLength(0);
});

test("drafts wait for their editor and fold independently of sold paintings", async ({
  page,
}) => {
  await stubPaintingFiles(page, {
    "available.md": stubMd("Available Seed"),
    "drafty.md": stubMd("Drafty", "draft: true\n"),
    "another.md": stubMd("Another", "draft: true\n"),
    "sold.md": stubMd("Sold Seed", "", true),
  });
  await page.clock.install();
  await page.goto("/admin");
  const row = page.locator(".row-card", { hasText: "Drafty" });
  await expect(row).toContainText("Preparing the page");
  await expect(row.locator("a")).toHaveCount(0);
  // The next build contains the new draft. Links appear without reloading.
  const published = await page.evaluate(() => {
    const rows = JSON.parse(
      document.getElementById("local-collection")?.textContent ?? "[]",
    );
    return JSON.stringify([
      {
        ...rows[0],
        mdPath: "src/content/paintings/drafty.md",
        slug: "drafty",
        draft: true,
        trash: false,
      },
    ]);
  });
  await page.route("**/admin", (route) =>
    route.fulfill({
      contentType: "text/html",
      body:
        '<script type="application/json" id="local-collection">' +
        published +
        "</script>",
    }),
  );
  await page.clock.fastForward(11000);
  await expect(row.locator(".row-title")).toHaveAttribute(
    "href",
    "/admin/paintings/drafty",
  );
  await expect(row.locator(".row-edit")).toHaveAttribute(
    "href",
    "/admin/paintings/drafty",
  );
  await expect(row.locator(".row-qr, .qr-mini")).toHaveCount(0);
  const groups = page.locator("#edit-list [data-group]");
  await expect(groups).toHaveCount(3);
  expect(
    await groups.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-group")),
    ),
  ).toEqual(["available", "drafts", "sold"]);
  for (const group of ["drafts", "sold"]) {
    const fold = page.locator(`#edit-list [data-group="${group}"]`);
    const card = fold.locator(".row-card").first();
    await expect(card).toBeVisible();
    await fold.locator("summary").click();
    await expect(card).toBeHidden();
    await expect(
      page.getByText("Available Seed", { exact: true }),
    ).toBeVisible();
    await fold.locator("summary").click();
    await expect(card).toBeVisible();
  }
});

test("published rows link to the buyer page, editor and matching QR card", async ({
  page,
}) => {
  await stubPaintingFiles(page);
  await page.goto("/admin");
  await expect(page.locator("#collection-search")).toBeHidden();
  await expect(page.locator("#collection-title")).toHaveText("Available");
  await expect(page.locator("#edit-list .row-card")).toHaveCount(
    paintings.length + drafts.length,
  );
  for (const draft of drafts) {
    const row = page
      .locator('[data-group="drafts"] .row-card')
      .filter({ hasText: draft.title });
    await expect(row.locator("a.row-title")).toHaveAttribute(
      "href",
      `/admin/paintings/${draft.slug}`,
    );
    await expect(row.locator(".row-qr")).toHaveCount(0);
  }
  for (const { slug } of paintings) {
    const row = page.locator(
      `#edit-list .row-card:has(a.row-title[href="/paintings/${slug}"])`,
    );
    await expect(row.locator(".row-edit")).toHaveAttribute(
      "href",
      `/admin/paintings/${slug}`,
    );
    const link = row.locator(".row-qr");
    await expect(link).toHaveAttribute("href", `/admin/qr-codes#qr-${slug}`);
    await expect(
      link.locator(`.qr-mini[data-slug="${slug}"] svg`),
    ).toBeAttached();
  }
  await page.locator('#edit-list .qr-mini[data-slug="first-thaw"]').click();
  await expect(page).toHaveURL(/\/admin\/qr-codes#qr-first-thaw$/);
  await expect(page.locator("#qr-first-thaw")).toBeInViewport();
});

async function dragFirstOntoLast(page: Page, group = "available") {
  const cards = page.locator(`[data-group="${group}"] .row-card`);
  // Dragging is wired after the first collection render. Before that a
  // drag is just a link drag, so wait for the attribute.
  await expect(cards.first()).toHaveAttribute("draggable", "true", {
    timeout: 15_000,
  });
  const n = await cards.count();
  expect(n).toBeGreaterThan(1);
  const before = await cards.locator(".row-title").allTextContents();
  const first = cards.nth(0);
  const last = cards.nth(n - 1);
  // Dropping on the last card's center places the dragged card before it.
  // dragTo performs a native drag. Manual mouse steps don't dispatch drop
  // in this Chromium.
  await first.dragTo(last);
  const expected = [...before.slice(1, n - 1), before[0], before[n - 1]];
  await expect
    .poll(() => cards.locator(".row-title").allTextContents())
    .toEqual(expected);
  return { n, before };
}

test("a rejected reorder rolls back before the next move", async ({ page }) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const { commits } = await stubPaintingFiles(page, {
    "a.md": stubMd("Apple", "order: 0\n"),
    "b.md": stubMd("Birch", "order: 1\n"),
    "c.md": stubMd("Cedar", "order: 2\n"),
    "d.md": stubMd("Dawn", "order: 3\n"),
  });
  let reject = true;
  await page.route("**/api/commit*", (route) => {
    if (reject && route.request().method() === "POST") {
      reject = false;
      return route.fulfill({ status: 409, json: { error: "Order rejected" } });
    }
    return route.fallback();
  });
  await page.goto("/admin");
  const cards = page.locator('[data-group="available"] .row-card');
  const names = cards.locator(".row-title");
  const original = ["Apple", "Birch", "Cedar", "Dawn"];
  await expect(names).toHaveText(original);
  const before = { targetPosition: { x: 4, y: 4 } };
  await cards.last().dragTo(cards.first(), before);
  await expect(page.locator("#admin-status")).toContainText("Order rejected");
  await expect(names).toHaveText(original);
  await cards.nth(1).dragTo(cards.first(), before);
  await expect(page.locator("#admin-status")).toContainText(
    "Gallery order saved",
  );
  await expect(names).toHaveText(["Birch", "Apple", "Cedar", "Dawn"]);
  expect(commits()[0]?.blobs).toHaveLength(2);
});

test("a stale drag reloads the other tab's order without writing duplicate positions", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const titles = ["Apple", "Birch", "Cedar", "Dawn"];
  const ordered = (names: string[]) =>
    Object.fromEntries(
      names.map((name, i) => [name + ".md", stubMd(name, `order: ${i}\n`)]),
    );
  const { files, commits } = await stubPaintingFiles(page, ordered(titles));
  await page.goto("/admin");
  const cards = page.locator('[data-group="available"] .row-card');
  await expect(cards.locator(".row-title")).toHaveText(titles);
  const newer = ["Dawn", "Apple", "Birch", "Cedar"];
  Object.assign(files, ordered(newer));
  await cards.nth(2).dragTo(cards.nth(1), { targetPosition: { x: 4, y: 4 } });
  await expect(page.locator("#admin-status")).toContainText(
    "Check the updated order",
  );
  await expect(cards.locator(".row-title")).toHaveText(newer);
  expect(commits()).toHaveLength(0);
});

test("failed and partial translations retry the missing languages next visit", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const { files, commits } = await stubPaintingFiles(page, {
    "hidden-study.md": paintingFiles["hidden-study.md"]!,
  });
  const requests: string[][] = [];
  await page.route("**/api/translate", (r) => {
    const { locales, words } = r.request().postDataJSON() as {
      locales: string[];
      words: Record<string, string>;
    };
    requests.push(locales);
    if (requests.length === 1)
      return r.fulfill({ status: 502, json: { error: "Try later" } });
    const translated = requests.length === 2 ? locales.slice(0, 1) : locales;
    return r.fulfill({
      json: {
        langs: Object.fromEntries(translated.map((code) => [code, words])),
      },
    });
  });
  const failure = page.waitForResponse(
    (r) => r.url().endsWith("/api/translate") && r.status() === 502,
  );
  await page.goto("/admin");
  await failure;
  await page.reload();
  await expect.poll(() => commits().length).toBe(1);
  await page.reload();
  await expect.poll(() => commits().length).toBe(2);
  expect(requests[0]?.length).toBeGreaterThan(1);
  expect(requests).toEqual([requests[0], requests[0], requests[0]?.slice(1)]);

  // Undoing a rename needs the old title again. The repository now
  // contains only the newer title, even though both were seen this visit.
  const initial = paintingFiles["hidden-study.md"]!;
  files["hidden-study.md"] = initial.replace("Hidden Study", "New Study");
  await page.reload();
  await expect.poll(() => commits().length).toBe(3);
  files["hidden-study.md"] = initial;
  await page.reload();
  await expect.poll(() => commits().length).toBe(4);
  expect(commits().at(-1)?.blobs[0]).toContain("Hidden Study");
});

for (const group of ["available", "sold"]) {
  test(`dragging ${group} paintings saves only changed positions`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
    );
    const sold = group === "sold";
    const files = sold
      ? {
          "sold-a.md": stubMd("Sold A", "order: 0\n", true),
          "sold-b.md": stubMd("Sold B", "order: 1\n", true),
          "sold-c.md": stubMd("Sold C", "order: 2\n", true),
        }
      : paintingFiles;
    const { commits } = await stubPaintingFiles(page, files);
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    await page.goto("/admin");
    if (!sold) {
      // Client-side navigation must rewire dragging when she returns.
      await page.locator('.site-nav a.sec[href="/admin/metrics"]').click();
      await expect(page.locator("#sec-views")).toBeVisible();
      await page.locator('.site-nav a.sec[href="/admin/guide"]').click();
      await expect(page.locator("#sec-info")).toBeVisible();
      await page.locator('.site-nav a.sec[href="/admin"]').click();
      await expect(page.locator("#edit-list")).toBeVisible();
    }
    const { n, before } = await dragFirstOntoLast(page, group);
    await expect(page.locator("#admin-status")).toContainText(
      sold ? "Sold order saved" : "Gallery order saved",
    );
    expect(commits()).toHaveLength(1);
    const [commit] = commits();
    expect(commit?.message).toBe("Reorder gallery");
    expect(commit?.blobs).toHaveLength(n - 1);
    const moved = commit?.blobs.find((md) =>
      md.includes(`title: "${before[0]}"`),
    );
    expect(moved).toMatch(new RegExp(`^order: ${n - 2}$`, "m"));
    expect(pageErrors).toEqual([]);
  });
}

// Exercise the real 3.5-second safety delay without sleeping through it.
async function confirmDeletion(page: Page) {
  const yes = page.locator("#row-confirm-yes");
  await expect(yes).toBeDisabled();
  await page.clock.fastForward(2000);
  await expect(yes).toBeDisabled();
  await page.clock.fastForward(1500);
  await expect(yes).toBeEnabled();
  await yes.click();
}

test("an open trash confirmation cannot remove a newly published draft", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const { files, commits } = await stubPaintingFiles(page, {
    "study.md": stubMd("Study", "draft: true\n"),
  });
  await page.clock.install();
  await page.goto("/admin");
  await page.locator('.row-del[data-slug="study"]').click();
  await expect(page.locator("#row-confirm-body")).toContainText("Study");
  files["study.md"] = stubMd("Winter");
  await confirmDeletion(page);
  await expect(page.locator("#admin-status")).toContainText(
    "Nothing was moved to trash",
  );
  await expect(page.locator('[data-group="available"] .row-title')).toHaveText(
    "Winter",
  );
  expect(commits()).toHaveLength(0);
});

test("a stale Restore cannot put a newer version of a trashed draft on sale", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const { files, commits } = await stubPaintingFiles(page, {
    "study.md": stubMd("Study", "draft: true\ntrash: true\n"),
  });
  await page.goto("/admin");
  await page.locator(".trash-fold summary").click();
  await expect(page.locator(".row-restore")).toBeVisible();
  // Another tab restored, published and trashed the same painting again.
  files["study.md"] = stubMd("Study", "trash: true\n");
  await page.locator(".row-restore").click();
  await expect(page.locator("#admin-status")).toContainText(
    "Nothing was restored",
  );
  await expect(page.locator(".trash-fold .row-title")).toHaveText("Study");
  expect(commits()).toHaveLength(0);
});

test("delete moves to trash, restore brings it back, purge destroys", async ({
  browser,
}) => {
  // Stored token means the live path: real commits, not the practice tab.
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const page = await authed.newPage();
  const { commits, destroys } = await stubPaintingFiles(page, {
    "trash-a.md": stubMd("Trash A"),
    "trash-b.md": stubMd("Trash B"),
  });
  await page.clock.install();
  await page.goto("/admin");
  const available = page.locator('[data-group="available"] .row-card');
  await expect(available).toHaveCount(2);
  // Delete asks first, then moves the painting to trash.
  await available.first().locator(".row-del").click();
  await expect(page.locator("#row-confirm")).toBeVisible();
  await expect(page.locator("#row-confirm-title")).toHaveText("Move to trash?");
  await confirmDeletion(page);
  await expect
    .poll(() => commits().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe("Move to trash: Trash A");
  expect(commits().at(-1)?.blobs[0] ?? "").toContain("trash: true");
  expect(commits().at(-1)?.blobs[0] ?? "").toMatch(
    /^trashedAt: "\d{4}-\d{2}-\d{2}"$/m,
  );
  await expect(available).toHaveCount(1);
  await expect(page.locator("#edit-list .trash-fold summary")).toContainText(
    "1 trashed",
  );
  await expect(page.locator("#admin-status")).toContainText(
    "30 days to change your mind",
  );
  await expect(page.locator(".trash-fold .row-card a")).toHaveCount(0);
  // Restore brings it back without a confirmation.
  await page.locator("#edit-list .trash-fold summary").click();
  await page.locator('[data-group="trash"] .row-restore').click();
  await expect
    .poll(() => commits().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe("Restore painting: Trash A");
  await expect(available).toHaveCount(2);
  await expect(page.locator("#edit-list .trash-fold")).toHaveCount(0);
  await expect(page.locator("#admin-status")).toContainText(
    "back in the collection",
  );
  // Delete forever asks again, then deletes the files.
  await available.first().locator(".row-del").click();
  await confirmDeletion(page);
  await expect
    .poll(() => commits().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe("Move to trash: Trash A");
  await page.locator("#edit-list .trash-fold summary").click();
  await page.locator('[data-group="trash"] .row-del').click();
  await expect(page.locator("#row-confirm-title")).toHaveText(
    "Delete forever?",
  );
  await confirmDeletion(page);
  await expect
    .poll(() => destroys().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe("Delete painting: Trash A");
  await expect(available).toHaveCount(1);
  await expect(page.locator("#edit-list .trash-fold")).toHaveCount(0);
  await expect(page.locator("#admin-status")).toContainText("forever");
  await authed.close();
});

test("empty trash destroys everything trashed at once", async ({ browser }) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const page = await authed.newPage();
  const today = new Date().toISOString().slice(0, 10);
  const { destroys } = await stubPaintingFiles(page, {
    "gone-a.md": stubMd("Gone A", `trash: true\ntrashedAt: ${today}\n`),
    "gone-b.md": stubMd("Gone B", `trash: true\ntrashedAt: ${today}\n`),
    "keeper.md": stubMd("Keeper"),
  });
  await page.clock.install();
  await page.goto("/admin");
  await expect(page.locator('[data-group="available"] .row-card')).toHaveCount(
    1,
  );
  // The trash fold starts closed.
  const fold = page.locator("#edit-list .trash-fold");
  await expect(fold.locator("summary")).toContainText("2 trashed");
  await expect(fold.locator(".row-card").first()).toBeHidden();
  await fold.locator("summary").click();
  await fold.locator(".row-empty").click();
  await expect(page.locator("#row-confirm-title")).toHaveText("Empty trash?");
  await confirmDeletion(page);
  await expect
    .poll(() => destroys().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe("Empty trash (2 paintings)");
  await expect(page.locator("#edit-list .trash-fold")).toHaveCount(0);
  await expect(page.locator('[data-group="available"] .row-card')).toHaveCount(
    1,
  );
  await expect(page.locator("#admin-status")).toContainText("gone for good");
  await authed.close();
});

test("a second tab restoring a painting protects it from all three permanent deletes", async ({
  browser,
}) => {
  for (const mode of ["individual", "empty", "automatic"]) {
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.addInitScript(() =>
      sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
    );
    const date =
      mode === "automatic"
        ? "2020-01-01"
        : new Date().toISOString().slice(0, 10);
    const { destroys } = await stubPaintingFiles(page, {
      "saved.md": stubMd(
        "Saved",
        `trash: true\ntrashedAt: ${date}\nimage: saved.jpg\n`,
      ),
    });
    let reads = 0;
    await page.route("**/api/commit*saved.md", (route) => {
      if (++reads === 1) return route.fallback();
      return route.fulfill({
        json: { content: stubMd("Saved", "image: saved.jpg\n") },
      });
    });
    await page.clock.install();
    await page.goto("/admin");
    if (mode !== "automatic") {
      const fold = page.locator("#edit-list .trash-fold");
      await expect(fold.locator("summary")).toContainText("1 trashed");
      await fold.locator("summary").click();
      await fold.locator(mode === "empty" ? ".row-empty" : ".row-del").click();
      await confirmDeletion(page);
    }
    await expect(
      page.locator('[data-group="available"] .row-card'),
    ).toContainText(["Saved"]);
    await expect(page.locator("#edit-list .trash-fold")).toHaveCount(0);
    expect(destroys(), mode).toHaveLength(0);
    await page.close();
  }
});

test("trash older than 30 days clears itself", async ({ browser }) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const page = await authed.newPage();
  const old = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  const { destroys } = await stubPaintingFiles(page, {
    "old.md": stubMd("Old", `trash: true\ntrashedAt: ${old}\n`),
    "keeper.md": stubMd("Keeper"),
  });
  await page.goto("/admin");
  // Loading the page clears old trash in one commit.
  await expect
    .poll(() => destroys().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe("Clear old trash (1 paintings)");
  await expect(page.locator("#admin-status")).toContainText(
    "trashed over 30 days ago",
  );
  await expect(page.locator("#edit-list .trash-fold")).toHaveCount(0);
  await expect(page.locator('[data-group="available"] .row-card')).toHaveCount(
    1,
  );
  await authed.close();
});

test("practice reordering ignores an unchanged drop and stores a real move locally", async ({
  page,
}) => {
  await page.clock.install();
  // Drop the second-to-last card on the last card's center. It's already
  // there, so nothing should change or show a toast. Without a token this
  // uses the practice overlay.
  await stubPaintingFiles(page);
  await page.goto("/admin");
  const cards = page.locator('[data-group="available"] .row-card');
  await expect(cards.first()).toHaveAttribute("draggable", "true", {
    timeout: 15_000,
  });
  const n = await cards.count();
  expect(n).toBeGreaterThan(1);
  const before = await cards.locator(".row-title").allTextContents();
  // Read immediately instead of toBeEmpty. The retrying assertion would
  // outlast the 6s toast and pass even if a toast appeared.
  expect(await page.locator("#admin-status").textContent()).toBe("");
  // Even in practice, saving probes the local backend before writing.
  // Catch that request even if the write has yet to finish.
  const saves: string[] = [];
  page.on("request", (req) => {
    if (
      req.url().endsWith("/api/studio-dev") ||
      (req.method() === "POST" && req.url().includes("/api/commit"))
    )
      saves.push(req.url());
  });
  await cards.nth(n - 2).dragTo(cards.nth(n - 1));
  await page.clock.fastForward(2000);
  expect(saves).toEqual([]);
  expect(await page.locator("#admin-status").textContent()).toBe("");
  expect(await cards.locator(".row-title").allTextContents()).toEqual(before);
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("studio-practice-v1"),
    ),
  ).toBe(null);

  await dragFirstOntoLast(page);
  await expect(page.locator("#admin-status")).toContainText(
    "kept in this tab",
    {
      timeout: 15_000,
    },
  );
  // Practice writes stay in this browser.
  const overlay = await page.evaluate(() =>
    window.localStorage.getItem("studio-practice-v1"),
  );
  expect(overlay).not.toBe(null);
  const upserts = (
    JSON.parse(overlay ?? "{}") as {
      upserts: Record<string, { order?: number }>;
    }
  ).upserts;
  const orders = Object.values(upserts ?? {}).map((u) => u.order);
  // As with the live commit, the unmoved last card is skipped, so n-1 rows
  // reach the overlay, each with a distinct position.
  expect(orders.length).toBe(n - 1);
  expect(new Set(orders).size).toBe(n - 1);
});

test("collection asks her to sign in again when the API refuses", async ({
  page,
}) => {
  await page.route(
    "**/api/commit*",
    async (route) =>
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "Unauthorized" }),
      }),
  );
  await page.goto("/admin");
  // Plain words, no token talk: her email sign-in ran out.
  await expect(page.locator("#edit-list")).toContainText(
    "Your sign-in has run out",
  );
  await expect(page.locator("#edit-list")).not.toContainText("token");
  await expect(page.locator("#collection-refresh")).toBeVisible();
});

test("an older dashboard response cannot move a sold painting back to Available", async ({
  page,
}) => {
  const name = "1943x1967.md";
  const before = paintingFiles[name];
  if (!before) throw new Error("Missing First Thaw fixture");
  const sold = before
    .replace("sold: false", "sold: true")
    .replace("price: 125.00", "price: 220.00");
  await stubPaintingFiles(page, { [name]: sold });
  const first: Route[] = [];
  await page.route(
    "**/api/commit*1943x1967.md*",
    (route) => {
      first.push(route);
    },
    { times: 1 },
  );
  await page.goto("/admin");
  await expect.poll(() => first.length).toBe(1);
  await page.locator('a.nav-cta[href="/admin/paintings/new"]').first().click();
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /draft/,
  );
  await page.locator(".crumbs a").first().click();
  const row = page
    .locator('[data-group="sold"] .row-card')
    .filter({ hasText: "First Thaw" });
  await expect(row).toContainText("$220 CAD");
  // Let the first request finish after the new dashboard has rendered.
  await first[0]?.fulfill({ json: { content: before } });
  await page.waitForLoadState("networkidle");
  await expect(row).toContainText("$220 CAD");
  await expect(
    page
      .locator('[data-group="available"] .row-card')
      .filter({ hasText: "First Thaw" }),
  ).toHaveCount(0);
});

test("the Guide distinguishes a tab-only token from blocked storage", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await page.route("**/api/commit*", (route) =>
    route.fulfill({ json: { content: '{"languages":[]}' } }),
  );
  await page.goto("/admin/guide");
  const token = page.locator("#admin-token");
  const status = page.locator("#admin-status");
  await page.locator("#sec-info summary").click();
  await token.fill("test");
  await token.blur();
  await expect(status).toContainText("only in this tab");
  await page.reload();
  await expect(token).toHaveValue("test");
  await page.locator("#sec-info summary").click();
  await token.fill("");
  await token.blur();
  await expect(status).toContainText("cleared");
  expect(
    await page.evaluate(() => sessionStorage.getItem("ADMIN_API_TOKEN")),
  ).toBeNull();
  await page.evaluate(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await token.fill("different");
  await token.blur();
  await expect(status).toContainText("couldn’t update");
});

test("language choices stay in sync with the save in progress", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const path = "src/content/languages.json";
  const reads: Route[] = [];
  const saves: Route[] = [];
  await page.route("**/api/commit*", (route) => {
    if (route.request().method() === "GET") reads.push(route);
    else saves.push(route);
  });
  await page.goto("/admin/guide");
  // Registration is blocked in these tests. Network status still works.
  await expect(page.locator("#cap-net")).toHaveText("online");
  await expect(page.locator("#cap-sw")).toHaveText("unavailable");
  await page.context().setOffline(true);
  await expect(page.locator("#cap-net")).toHaveText("offline");
  await page.context().setOffline(false);
  await expect(page.locator("#cap-net")).toHaveText("online");
  const french = page.locator("#lang-choices input[value=fr]");
  const spanish = page.locator("#lang-choices input[value=es]");
  await expect.poll(() => reads.length).toBe(1);
  await expect(french).toBeDisabled();
  const initial = JSON.stringify({ languages: ["fr", "es"] });
  await reads[0]?.fulfill({ json: { content: initial } });
  await expect(french).toBeEnabled();
  await expect(page.locator("#lang-save")).toBeDisabled();
  await french.uncheck();
  await page.locator("#lang-save").click();
  await expect.poll(() => saves.length).toBe(1);
  await expect(spanish).toBeDisabled();
  expect(saves[0]?.request().postDataJSON().expected).toEqual({
    [path]: initial,
  });
  const file = saves[0]?.request().postDataJSON().files[0];
  const codes = JSON.parse(
    Buffer.from(file.contentBase64, "base64").toString(),
  ).languages;
  expect(codes).toContain("es");
  expect(codes).not.toContain("fr");
  await saves[0]?.fulfill({ status: 201, json: { ok: true, commit: "test" } });
  await expect(page.locator("#admin-status")).toContainText("Saved");
  await expect(spanish).toBeEnabled();
  await expect(page.locator("#lang-save")).toBeDisabled();
  const saved = Buffer.from(file.contentBase64, "base64").toString();
  await page.reload();
  await expect.poll(() => reads.length).toBe(2);
  await reads[1]?.fulfill({ json: { content: saved } });
  await expect(french).not.toBeChecked();
  await spanish.uncheck();
  await expect(page.locator("#admin-status")).toBeEmpty();
  await page.locator("#lang-save").click();
  await expect.poll(() => saves.length).toBe(2);
  const second = saves[1]?.request().postDataJSON();
  expect(second.expected).toEqual({ [path]: saved });
  expect(
    JSON.parse(Buffer.from(second.files[0].contentBase64, "base64").toString())
      .languages,
  ).toEqual([]);
  await saves[1]?.fulfill({
    status: 409,
    json: { error: "Languages changed. Reload." },
  });
  await expect(page.locator("#admin-status")).toContainText("Reload");
  await expect(spanish).not.toBeChecked();
  const reload = page.getByRole("button", { name: "Reload languages" });
  await reload.click();
  await expect.poll(() => reads.length).toBe(3);
  await reads[2]?.fulfill({ status: 503, json: { error: "Unavailable" } });
  await expect(spanish).toBeDisabled();
  await expect(page.locator("#admin-status")).toContainText("Reload");
  await reload.click();
  await expect.poll(() => reads.length).toBe(4);
  await reads[3]?.fulfill({ json: { content: saved } });
  await expect(spanish).toBeChecked();
  await expect(spanish).toBeEnabled();
  await expect(french).not.toBeChecked();
  await expect(page.locator("#lang-save")).toBeDisabled();
  expect(saves).toHaveLength(2);
});

test("the collection works before counts arrive and updates without replacing photos", async ({
  page,
}) => {
  await stubPaintingFiles(page);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/analytics*", async (route) => {
    await held;
    await route.fulfill({
      json: {
        views: [
          { slug: "first-thaw", views: 10 },
          { slug: "prairie-moon", views: 1 },
        ],
        unconfigured: false,
      },
    });
  });
  await page.goto("/admin");
  await expect(page.locator("#edit-list")).toContainText("First Thaw");
  await expect(page.locator("#edit-list")).not.toContainText("view");
  const img = page.locator("#edit-list img.thumb").first();
  await expect(img).toBeVisible();
  const handle = await img.elementHandle();
  release();
  await expect(page.locator('.row-card:has-text("First Thaw")')).toContainText(
    "10 views",
  );
  expect(await handle?.evaluate((el) => el.isConnected)).toBe(true);
  await expect(
    page.locator('.row-card:has-text("Prairie Moon")'),
  ).toContainText("1 view");
  // Navigate client-side to a buyer page and back.
  await page.locator("#edit-list a.row-title").first().click();
  await expect(page).toHaveURL(/\/paintings\//);
  await page.goBack();
  await expect(page).toHaveURL(/\/admin/);
  // Init runs again on return. The lists refill and Add painting still
  // opens its room.
  await expect(page.locator('.row-card:has-text("First Thaw")')).toContainText(
    "10 views",
  );
  await page.locator('nav a.nav-cta[href="/admin/paintings/new"]').click();
  await expect(page.locator("#de-title")).toBeVisible();
});

test("collection counts follow renames and reordering and forget missing totals", async ({
  page,
}) => {
  const files = {
    "a.md": stubMd("Amber", 'slugHistory: "honey"\norder: 0\n'),
    "b.md": stubMd("Blue", "order: 1\n"),
    "c.md": stubMd("Cyan", "order: 2\n"),
  };
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await stubPaintingFiles(page, files);
  let views = [
    { slug: "amber", views: 4 },
    { slug: "honey", views: 12 },
    { slug: "blue", views: 1 },
  ];
  let release: () => void = () => {};
  const hold = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/analytics*", async (r) => {
    await hold;
    await r.fulfill({ json: { views } });
  });
  await page.goto("/admin");
  const amber = page.locator('.row-card:has-text("Amber")');
  await expect(amber).toBeVisible();
  release();
  await expect(amber).toContainText("16 views");
  await dragFirstOntoLast(page, "available");
  await expect(page.locator("#admin-status")).toContainText(
    "Gallery order saved",
  );
  await expect(amber).toContainText("16 views");
  views = [{ slug: "blue", views: 5 }];
  await page.locator('.site-nav a.sec[href="/admin/guide"]').click();
  await expect(page.locator("#sec-info")).toBeVisible();
  await page.locator('.site-nav a.sec[href="/admin"]').click();
  await expect(page.locator('.row-card:has-text("Blue")')).toContainText(
    "5 views",
  );
  await expect(amber).not.toContainText("views");
});

test("metrics rank paintings and show visits by day and source", async ({
  page,
}) => {
  const days = Array.from({ length: 31 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, "0")}`,
    visits: i === 20 ? 50 : i % 7 === 0 ? 10 : 0,
    views: 0,
  }));
  const metrics = {
    days,
    visits: 100,
    views: 140,
    visitsBefore: 40,
    paintings: [
      { slug: "prairie-moon", views: 7 },
      { slug: "first-thaw", views: 10 },
    ],
    sources: [
      { name: "Direct", visits: 80 },
      { name: "Instagram", visits: 20 },
    ],
    places: [{ code: "CA", visits: 90 }],
    devices: [
      { kind: "phone", visits: 75 },
      { kind: "computer", visits: 25 },
    ],
  };
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/analytics*", async (route) => {
    await pending;
    await route.fulfill({ json: { views: metrics.paintings, metrics } });
  });
  await page.goto("/admin/metrics");
  // The list works while loading. Moving up the ranking keeps her place.
  const link = page.locator('.metric-title[href="/paintings/prairie-moon"]');
  await link.focus();
  release();
  // The most viewed painting ranks first.
  const rows = page.locator("#stats-body .metric-row");
  await expect(rows.first()).toContainText("First Thaw");
  await expect(rows.first()).toContainText("10 views");
  await expect(rows.nth(1)).toContainText("Prairie Moon");
  await expect(link).toBeFocused();
  await expect(rows.first().locator(".metric-thumb")).toHaveJSProperty(
    "naturalWidth",
    144,
  );
  await expect(rows).toHaveCount(paintings.length);
  await expect(page.locator("#stats-total")).toHaveText("100");
  await expect(page.locator("#stats-trend")).toHaveText(
    "Up from about 40 the month before.",
  );
  await expect(page.locator("#stats-chart")).toBeVisible();
  await expect(page.locator("#stats-bars .hit")).toHaveCount(31);
  await expect(page.locator("#stats-last-day")).toHaveText("Oct 31 UTC");
  await page.locator("#stats-bars .hit").nth(20).hover();
  await expect(page.locator("#stats-chart-label")).toHaveText(
    "Oct 21: about 50 visits",
  );
  await expect(page.locator("#stats-sources")).toContainText("Instagram");
  await expect(page.locator("#stats-places")).toContainText("Canada");
  await expect(page.locator("#stats-devices li").first()).toContainText(
    "Phones",
  );
  await expect(page.locator("#stats-devices li").first()).toContainText("75%");
});

test("metrics page stays count-less with plain words when empty", async ({
  page,
}) => {
  await page.route("**/api/analytics*", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ views: [], unconfigured: true }),
    }),
  );
  await page.goto("/admin/metrics");
  // Titles render while the counts are pending.
  await expect(page.locator("#stats-body")).toContainText("First Thaw");
  await expect(page.locator("#stats-total")).toHaveText("—");
  await expect(page.locator("#stats-note")).not.toBeEmpty();
});

test("dead analytics leaves rows alone, with no card or note", async ({
  page,
}) => {
  await stubPaintingFiles(page);
  // Later routes take precedence, overriding the mock's analytics response.
  await page.route(
    "**/api/analytics*",
    async (route) => await route.abort("failed"),
  );
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().includes("/api/analytics"),
  );
  await page.goto("/admin");
  await failed;
  await expect(page.locator("#edit-list")).toContainText("First Thaw");
  await expect(page.locator("#edit-list")).not.toContainText("view");
});

test("admin mode opens the correct editor from the public gallery", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await stubPaintingFiles(page);
  await page.goto("/");
  await page.locator('#main a.card[href="/paintings/first-thaw"]').click();
  await expect(page.locator('#admin-bar a[href="/admin"]')).toBeVisible();
  // The painting link grows into the page. Its transition can still cover the editor link.
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-astro-transition",
  );
  await page
    .locator('#admin-bar a[href="/admin/paintings/first-thaw"]')
    .click();
  await expect(page.locator("#de-title")).toHaveValue("First Thaw");
});

test("studio navigation and collection fit phones, tablets and desktop", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(page.locator("#admin-token")).toHaveCount(0);
  await expect(page.locator(".site-nav [aria-current=page]")).toHaveText(
    "Collection",
  );
  await expect(page.locator("#signature")).toHaveAttribute("href", "/admin");
  await expect(page.locator("#edit-list .row-card").first()).toBeVisible();
  for (const width of [1280, 960, 820, 600, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
    await expect(
      page.locator('a.nav-cta[href="/admin/paintings/new"]'),
    ).toBeInViewport({ ratio: 1 });
  }
  await expect(
    page.locator('.site-nav .nav-links a.keep[href="/"]'),
  ).toBeVisible();
});

test("send email button confirms the list before broadcasting", async ({
  page,
}) => {
  let total = 3;
  let sends = 0;
  let finishCount = () => {};
  const counting = new Promise<void>((resolve) => {
    finishCount = resolve;
  });
  let finishSend = () => {};
  const sending = new Promise<void>((resolve) => {
    finishSend = resolve;
  });
  await page.goto("/admin/email");
  // With three addresses on the list, the button asks before sending.
  await page.route("**/api/collectors", async (route) => {
    await counting;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ total }),
    });
  });
  await page.route("**/api/notify", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          total: 0,
          emailSubject: "New painting at Barbara Straka's studio",
          emailText: "A new painting is hung in the gallery — come look:",
          emailHtml: "<h1>New painting</h1><p>Come look</p>",
        }),
      });
      return;
    }
    sends++;
    expect(route.request().postDataJSON().email).toEqual({
      subject: "Art show",
      body: "Meet me at 5",
    });
    await sending;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        sent: 0,
        total: 0,
        emailed: true,
        emailTotal: 3,
      }),
    });
  });
  const btn = page.locator("#email-send");
  const status = page.locator("#email-status");
  const asked: string[] = [];
  const subject = page.locator("#email-subject");
  const body = page.locator("#email-body");
  await subject.fill("Art show");
  await body.fill("Meet me at 5");
  page.on("dialog", async (dialog) => {
    asked.push(dialog.message());
    // First say no, then yes.
    if (asked.length === 1) await dialog.dismiss();
    else await dialog.accept();
  });
  // Declining sends nothing and re-enables the button.
  await btn.click();
  try {
    await expect(subject).not.toBeEditable();
    await expect(body).not.toBeEditable();
  } finally {
    finishCount();
  }
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toBe("This will email 3 subscribers. Are you sure?");
  await expect(status).toBeEmpty();
  await expect(btn).toBeEnabled();
  await expect(body).toBeEditable();
  // The same words stay visible while counting and while sending.
  await btn.click();
  try {
    await expect.poll(() => sends).toBe(1);
    await expect(subject).not.toBeEditable();
    await expect(body).not.toBeEditable();
  } finally {
    finishSend();
  }
  await expect(status).toContainText("Emailed 3 subscribers.");
  await expect(btn).toBeEnabled();
  await expect(subject).toBeEditable();
  await body.fill("Meet me at 6");
  await expect(status).toBeEmpty();
  // A zero count must not start an unconfirmed send to a changing list.
  total = 0;
  await btn.click();
  await expect(status).toContainText("Nobody to email");
  expect(sends).toBe(1);
  expect(asked).toHaveLength(2);
});

test("send email asks even when the count didn't load", async ({ page }) => {
  // The count request fails, so the button still asks. Declining sends
  // nothing.
  await page.route("**/api/collectors", async (route) => {
    await route.abort();
  });
  let posted = false;
  await page.route("**/api/notify", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          total: 0,
          emailSubject: "Preview subject line",
          emailText: "Preview body words.",
          emailHtml: "<h1>Preview subject line</h1><p>Preview body words.</p>",
        }),
      });
      return;
    }
    posted = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ sent: 0, total: 0, emailed: true, emailTotal: 0 }),
    });
  });
  await page.goto("/admin/email");
  const asked: string[] = [];
  page.on("dialog", async (dialog) => {
    asked.push(dialog.message());
    await dialog.dismiss();
  });
  await page.locator("#email-send").click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toBe("Couldn't load the subscriber count — send anyway?");
  await expect(page.locator("#email-status")).toBeEmpty();
  await expect(page.locator("#email-send")).toBeEnabled();
  expect(posted).toBe(false);
});

test("email page previews the exact email buyers get", async ({ page }) => {
  const posts: unknown[] = [];
  await page.route("**/api/collectors", (route) =>
    route.fulfill({ json: { total: 1 } }),
  );
  await page.route("**/api/notify", async (route) => {
    if (route.request().method() === "POST") {
      posts.push(route.request().postDataJSON());
      if (posts.length === 1) return route.abort();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          sent: 1,
          total: 1,
          emailed: true,
          emailTotal: 1,
          repeat: true,
        }),
      });
      return;
    }
    // Echo the draft fields the way the server composes them.
    const params = new URL(route.request().url()).searchParams;
    const esc = (s: string): string =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const subject = params.get("subject") ?? "";
    const bodyText = params.get("body") ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        total: 1,
        emailSubject: subject,
        emailText: bodyText,
        emailHtml: `<h1>${esc(subject)}</h1><p>${esc(bodyText)}</p>`,
      }),
    });
  });
  await page.goto("/admin/email");
  // Both fields start with the standard text.
  await expect(page.locator("#email-subject")).toHaveValue(
    "New painting at Barbara Straka's studio",
  );
  await expect(page.locator("#email-body")).toHaveValue(
    "A new painting is hung in the gallery — come look: https://barbart.ca",
  );
  await expect(page.locator("#email-preview")).toBeVisible();
  await expect(page.locator("#email-preview-subject")).toHaveText(
    "New painting at Barbara Straka's studio",
  );
  // The body is the styled email in a sandboxed iframe.
  const frame = page.frameLocator("#email-preview-body");
  await expect(frame.locator("h1")).toHaveText(
    "New painting at Barbara Straka's studio",
  );
  await expect(frame.locator("body")).toContainText("come look");
  // The frame fits the email: no empty band under the unsubscribe line.
  await expect
    .poll(() =>
      page.locator("#email-preview-body").evaluate((f) => {
        const doc = f instanceof HTMLIFrameElement ? f.contentDocument : null;
        if (doc === null) return 999;
        // The email's own content, not the frame-filling page around it.
        const content = doc.body.firstElementChild?.getBoundingClientRect();
        if (content === undefined) return 999;
        return Math.abs(f.getBoundingClientRect().height - content.bottom);
      }),
    )
    .toBeLessThan(12);
  // Clearing a standard field then retrying after a reload must keep the
  // same send ID as the prefilled text.
  await page.locator("#email-subject").fill("");
  // Typed text shows in the preview and is included in the send.
  await page.locator("#email-body").fill("Fresh off the easel");
  await expect(frame.locator("body")).toContainText("Fresh off the easel");
  page.on("dialog", async (dialog) => {
    await dialog.accept();
  });
  await page.locator("#email-send").click();
  await expect(page.locator("#email-status")).toContainText(
    "Couldn't confirm delivery",
  );
  await page.reload();
  await expect(page.locator("#email-preview")).toBeVisible();
  await page.route("**/api/notify?*", (route) =>
    route.fulfill({ status: 503, json: { error: "Preview unavailable" } }),
  );
  await page.locator("#email-body").fill("Fresh off the easel");
  await expect(page.locator("#email-preview")).toBeHidden();
  await expect(page.locator("#email-preview-fallback")).toContainText(
    "subject and message above",
  );
  await page.locator("#email-send").click();
  await expect(page.locator("#email-status")).toContainText(
    "No second copy was sent",
  );
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toEqual({
    confirmedCount: 1,
    sendId: expect.any(String),
    email: {
      subject: "New painting at Barbara Straka's studio",
      body: "Fresh off the easel",
    },
  });
});

test("collection falls back to the baked-in list when the API fails", async ({
  page,
}) => {
  // If the list call fails in dev, the page falls back to its baked list
  // with practice edits and deletes.
  await page.route("**/api/commit*", async (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "boom" }),
    }),
  );
  await page.goto("/admin");
  const rows = page.locator('#edit-list a.row-title[href^="/paintings/"]');
  await expect(rows.first()).toBeVisible();
  // Every row still has a thumbnail and one Edit link.
  await expect(page.locator("#edit-list .row-edit")).toHaveCount(
    await page.locator("#edit-list .row-card").count(),
  );
  await expect(page.locator("#edit-list img.thumb").first()).toBeVisible();
  await expect(page.locator("#collection-refresh")).toBeHidden();
  await expect(page.locator("#collection-dev")).toContainText(
    "Development only",
  );
  // Script-built rows still get the studio styles.
  const color = await rows.first().evaluate((el) => getComputedStyle(el).color);
  // Accent color in either serialization (rgb or P3).
  expect(color).toMatch(/164, 74, 36|0\.622 0\.289 0\.133/);
  const box = await rows.first().evaluate((el) => {
    const li = el.closest("li");
    return li === null ? "" : getComputedStyle(li).borderStyle;
  });
  expect(box).not.toBe("none");
});

test("a practice draft appears on the dashboard until practice changes are cleared", async ({
  page,
}) => {
  await fillDraft(page, "Practice Piece");
  await page.locator("#de-save-draft").click();
  await expect(page.locator("#admin-status")).toContainText(
    'Draft "Practice Piece" kept',
    { timeout: 15_000 },
  );
  await expect(page).toHaveURL(/\/admin\/?$/);
  const list = page.locator("#edit-list");
  await expect(list.locator('[data-group="drafts"]')).toContainText(
    "Practice Piece",
  );
  const local = list.locator(".row-card").filter({ hasText: "Practice Piece" });
  await expect(local).toContainText("Practice only");
  await expect(local.locator("a")).toHaveCount(0);
  await expect(local.locator(".row-del")).toBeVisible();
  await page.locator("#practice-reset").click();
  await expect(list).not.toContainText("Practice Piece");
  await expect(list).toContainText("First Thaw");
  await expect(page.locator("#practice-reset")).toBeHidden();
});

test("dashboard delete asks first, then removes the row", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "studio-practice-v1",
      JSON.stringify({
        upserts: {
          "doomed-piece": {
            slug: "doomed-piece",
            title: "Doomed Piece",
            price: 10,
            sold: false,
            alt: "",
            description: "",
            widthIn: "",
            heightIn: "",
            depthIn: "",
            medium: "",
            draft: true,
          },
        },
        deletes: [],
      }),
    );
  });
  await page.clock.install();
  await page.goto("/admin");
  // On desktop, drafts get their own fold below Available.
  await expect(async () => {
    const availBox = await page
      .locator('#edit-list .list-group[data-group="available"]')
      .boundingBox();
    const draftsBox = await page
      .locator('#edit-list .drafts-fold[data-group="drafts"]')
      .boundingBox();
    expect(availBox).not.toBe(null);
    expect(draftsBox).not.toBe(null);
    if (availBox === null || draftsBox === null) return;
    expect(draftsBox.y).toBeGreaterThan(availBox.y + availBox.height);
  }).toPass();
  const row = page.locator('.row-card:has-text("Doomed Piece")');
  await expect(row).toBeVisible();
  const del = row.locator(".row-del");
  const modal = page.locator("#row-confirm");
  const yes = page.locator("#row-confirm-yes");
  // Clicking opens the confirmation without deleting or navigating.
  await del.click();
  await expect(modal).toBeVisible();
  await expect(page.locator("#row-confirm-body")).toContainText("Doomed Piece");
  await expect(yes).toBeDisabled();
  await expect(yes).toHaveText(/Move to trash \(\d\)/);
  await expect(row).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/?$/);
  // "Keep it" cancels and leaves the row.
  await page.locator("#row-confirm-no").click();
  await expect(modal).toBeHidden();
  await expect(row).toBeVisible();
  // After 3.5 seconds the confirm button enables and works.
  await del.click();
  await confirmDeletion(page);
  await expect(row).toHaveCount(0);
  await expect(page.locator("#admin-status")).toContainText(
    'Deleted "Doomed Piece"',
  );
});

test("Leave Admin clears the backup sign-in from every kind of room", async ({
  page,
}) => {
  for (const path of [
    "/admin",
    "/admin/metrics",
    "/admin/paintings/new",
    "/admin/paintings/first-thaw",
    "/admin/preview/first-thaw",
  ]) {
    await page.goto(path);
    // Set once. addInitScript would restore the token after leaving.
    await page.evaluate(() => {
      localStorage.setItem("ADMIN_API_TOKEN", "test");
      sessionStorage.setItem("ADMIN_API_TOKEN", "test");
    });
    const exit = page.locator("#leave-admin");
    await expect(exit).toContainText("Leave Admin");
    await exit.click();
    await expect(page).toHaveURL("/");
    expect(
      await page.evaluate(() => [
        localStorage.getItem("ADMIN_API_TOKEN"),
        sessionStorage.getItem("ADMIN_API_TOKEN"),
      ]),
      path,
    ).toEqual([null, null]);
  }
});

test("scheduled drafts whose day has come publish themselves", async ({
  browser,
}) => {
  const authed = await browser.newContext();
  await authed.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const page = await authed.newPage();
  const { commits, files } = await stubPaintingFiles(page, {
    "soon.md": stubMd("Early Study", `draft: true\npublishOn: "2000-01-01"\n`),
    "later.md": stubMd("Later", `draft: true\npublishOn: "2999-01-01"\n`),
    "held.md": stubMd(
      "Held",
      `draft: true\ntrash: true\npublishOn: "2000-01-01"\nalertOnPublish: "email"\n`,
    ),
  });
  // Another tab saves between the list read and the publication check.
  let reads = 0;
  await page.route("**/api/commit*", (route) => {
    const req = route.request();
    if (
      req.method() === "GET" &&
      req.url().includes("soon.md") &&
      ++reads === 2
    ) {
      files["soon.md"] = files["soon.md"]!.replace(
        "Early Study",
        "Soon",
      ).replace("price: 100", "price: 250");
    }
    return route.fallback();
  });
  await page.goto("/admin");
  // Loading the page publishes the due draft in one commit.
  await expect
    .poll(() => commits().at(-1)?.message ?? null, { timeout: 15_000 })
    .toBe('Publish scheduled painting: "Soon"');
  const published = commits().at(-1)?.blobs[0] ?? "";
  expect(published).toMatch(/^draft: false$/m);
  expect(published).not.toMatch(/^publishOn:/m);
  await expect(page.locator("#admin-status")).toContainText('Published "Soon"');
  const publishedRow = page.locator('[data-group="available"] .row-card');
  await expect(publishedRow).toContainText("$250 CAD");
  await publishedRow.locator(".row-del").click();
  await expect(page.locator("#row-confirm-body")).toContainText('"Soon"');
  await page.locator("#row-confirm-no").click();
  // Soon is now available. Later stays a draft and shows its date.
  await expect(page.locator('[data-group="available"] .row-card')).toHaveCount(
    1,
  );
  await expect(page.locator('[data-group="drafts"] .row-card')).toHaveCount(1);
  await expect(page.locator('[data-group="drafts"] .row-card')).toContainText(
    "goes live 2999-01-01",
  );
  // Restore must not approve a publication or a mailing.
  await page.locator(".trash-fold summary").click();
  await page.locator(".row-restore").click();
  await expect(page.locator('[data-group="drafts"] .row-card')).toHaveCount(2);
  expect(commits()).toHaveLength(2);
  const restored = commits()[1]?.blobs[0] ?? "";
  expect(restored).toContain("draft: true");
  expect(restored).not.toMatch(
    /trash:|publishOn:|alertOnPublish:|announcementId:/,
  );
  await authed.close();
});

// Stub the print dialog and count actual calls, then inspect the print layout.
async function trackPrints(page: Page) {
  const tracker = await page.evaluateHandle(() => {
    const record = { calls: 0 };
    window.print = () => {
      record.calls += 1;
    };
    return record;
  });
  return () => tracker.evaluate((record) => record.calls);
}

test("each published painting gets a QR card and printing selects only its card", async ({
  page,
}) => {
  await page.goto("/admin/qr-codes");
  const prints = await trackPrints(page);
  await expect(page.locator(".qr-card")).toHaveCount(paintings.length);
  for (const p of paintings) {
    const card = page.locator(`.qr-card[id="qr-${p.slug}"]`);
    await expect(card).toBeVisible();
    const code = card.locator(".qr-code img");
    await expect(code).toBeVisible();
    await code.evaluate((image: HTMLImageElement) => image.decode());
    const link = new URL(await card.locator(".qr-url").innerText());
    expect(link.origin).toBe("https://barbart.ca");
    expect(link.pathname).toMatch(/^\/q\/[a-f0-9]{16}$/);
    const redirect = await page.request.get(link.pathname, { maxRedirects: 0 });
    expect(redirect.status()).toBe(302);
    expect(
      new URL(redirect.headers()["location"] ?? "", redirect.url()).pathname,
    ).toBe(`/paintings/${p.slug}`);
  }
  const first = page.locator(".qr-card").first();
  await first.locator(".qr-print-one").click();
  await expect.poll(prints).toBe(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#background")).toBeHidden();
  await expect(page.locator(".qr-card:visible")).toHaveCount(1);
  await expect(first).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".qr-card:visible")).toHaveCount(paintings.length);
});

test("qr codes page prints the artist plaque and downloads a 5x7 PDF with optional Instagram", async ({
  page,
}) => {
  // A browser can retry the original request. Only the button adds a fresh URL.
  await page.route("**/artist-plaque-qr*.webp", (r) =>
    r.fulfill({ status: 503 }),
  );
  await page.goto("/admin/qr-codes");
  const printPlaque = page.locator("#plaque-print");
  await expect(printPlaque).toHaveText("Retry plaque code");
  await expect(page.locator("#plaque-code-error")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".plaque-sheet")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator("#plaque-pdf")).toBeDisabled();
  await expect(page.locator("#qr-print")).toBeEnabled();
  await printPlaque.click();
  await expect(printPlaque).toHaveText("Print plaque");
  await expect(page.locator("#plaque-pdf")).toBeEnabled();
  await page.unroute("**/artist-plaque-qr*.webp");
  const secPlaque = page.locator("#sec-plaque");
  const sheet = secPlaque.locator(".plaque-sheet");
  const igAdd = page.locator("#plaque-ig-add");
  const igSaved = page.locator("#plaque-ig-saved");
  const igLink = page.locator("#plaque-ig-link");
  const igForm = page.locator("#plaque-ig-form");
  const igInput = page.locator("#plaque-ig-input");
  const igError = page.locator("#plaque-ig-error");
  const igPreview = page.locator("#plaque-ig");
  const igCard = page.locator("#plaque-ig-card");

  await expect(secPlaque).toBeVisible();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".plaque-url")).toHaveText("barbart.ca");
  await expect(igAdd).toBeVisible();
  await expect(igSaved).toBeHidden();
  await expect(igForm).toBeHidden();
  await expect(igPreview).toBeHidden();
  await expect(igCard).toBeHidden();
  await expect
    .poll(() =>
      sheet
        .locator(".plaque-qr img")
        .evaluate(
          (img) =>
            img instanceof HTMLImageElement &&
            img.complete &&
            img.naturalWidth > 0,
        ),
    )
    .toBe(true);

  // Rejects partial prefixes without flashing a bogus @https preview, and
  // clearing an unsaved draft clears the preview.
  await igAdd.click();
  await expect(igForm).toBeVisible();
  await igInput.fill("https://");
  await expect(igPreview).toBeHidden();
  await igInput.fill("draftname");
  await expect(igPreview).toHaveText("Instagram: @draftname");
  await igInput.fill("");
  await expect(igPreview).toBeHidden();

  // Rejects non-profile URLs and emails with a clear inline error.
  await igInput.fill("https://www.instagram.com/p/C8x123/");
  await page.locator("#plaque-ig-save").click();
  await expect(igError).toBeVisible();
  await expect(igInput).toHaveAttribute("aria-invalid", "true");
  await igInput.fill("barbara@gmail.com");
  await page.locator("#plaque-ig-save").click();
  await expect(igError).toBeVisible();

  // Saving a valid Instagram profile link hides Add Instagram, shows the
  // clickable account link, updates the plaque preview, and renders a
  // painted Instagram QR card.
  await igInput.fill("https://www.instagram.com/Barbara.Straka/?igsh=abc");
  await page.locator("#plaque-ig-save").click();
  await expect(igForm).toBeHidden();
  await expect(igAdd).toBeHidden();
  await expect(igSaved).toBeVisible();
  await expect(igLink).toContainText("@Barbara.Straka");
  await expect(igLink).toHaveAttribute(
    "href",
    "https://www.instagram.com/Barbara.Straka/",
  );
  await expect(igLink).toHaveAttribute("target", "_blank");
  await expect(igLink).toHaveAttribute("rel", "noopener noreferrer");
  await expect(igPreview).toBeVisible();
  await expect(igPreview).toHaveText("Instagram: @Barbara.Straka");
  await expect(igCard).toBeVisible();
  await expect(igCard.locator("#plaque-ig-qr svg")).toBeAttached();
  await expect(page.locator("#admin-status")).toBeEmpty();

  // Persists across reload in local preview storage.
  await page.reload();
  await expect(igAdd).toBeHidden();
  await expect(igSaved).toBeVisible();
  await expect(igLink).toContainText("@Barbara.Straka");
  await expect(igPreview).toHaveText("Instagram: @Barbara.Straka");
  await expect(igCard.locator("#plaque-ig-qr svg")).toBeAttached();

  // The PDF page size is in points, 72 per inch.
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#plaque-pdf").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("barbara-straka-plaque-5x7.pdf");
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk as Uint8Array));
  }
  const pdfText = Buffer.concat(chunks).toString("latin1");
  expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
  expect(pdfText).toContain("/MediaBox [0 0 360 504]");

  const prints = await trackPrints(page);
  // Print plaque isolates only the 5x7 plaque sheet.
  await page.locator("#plaque-print").click();
  await expect.poll(prints).toBe(1);
  await expect(page.locator("#main")).toHaveClass(/printing-plaque/);
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(igPreview).toBeVisible();
  await expect(igCard).toBeHidden();
  await expect(igSaved).toBeHidden();
  await expect(page.locator("#sec-qr")).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#main")).not.toHaveClass(/printing-plaque/);

  // Print Instagram code isolates only the painted Instagram QR card.
  await page.emulateMedia({ media: "screen" });
  await page.locator("#plaque-ig-print").click();
  await expect.poll(prints).toBe(2);
  await expect(page.locator("#main")).toHaveClass(/printing-ig/);
  await page.emulateMedia({ media: "print" });
  await expect(igCard).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(page.locator("#sec-qr")).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#main")).not.toHaveClass(/printing-ig/);

  // Edit + Escape cancels cleanly without overwriting the saved account.
  await page.emulateMedia({ media: "screen" });
  await page.locator("#plaque-ig-edit").click();
  await expect(igForm).toBeVisible();
  await expect(igInput).toHaveValue("@Barbara.Straka");
  const prior = await page.locator("#plaque-ig-qr").innerHTML();
  // Check immediately in the same event, before the debounce can fire.
  const printable = await igInput.evaluate((input: HTMLInputElement) => {
    input.value = "@someoneelse";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return (
      document.querySelector<HTMLButtonElement>("#plaque-ig-print")
        ?.disabled === false
    );
  });
  expect(printable).toBe(false);
  await expect(page.locator("#plaque-ig-print")).toBeEnabled();
  await expect(page.locator("#plaque-ig-card-link")).toHaveText("@someoneelse");
  expect(await page.locator("#plaque-ig-qr").innerHTML()).not.toBe(prior);
  await igInput.press("Escape");
  await expect(igForm).toBeHidden();
  await expect(igSaved).toBeVisible();
  await expect(igPreview).toHaveText("Instagram: @Barbara.Straka");
  await expect(page.locator("#plaque-ig-card-link")).toHaveText(
    "@Barbara.Straka",
  );
  await expect(igCard).toBeVisible();
  expect(await page.locator("#plaque-ig-qr").innerHTML()).toBe(prior);

  // Remove clears everything and brings back Add Instagram.
  await page.locator("#plaque-ig-remove").click();
  await expect(igPreview).toBeHidden();
  await expect(igCard).toBeHidden();
  await expect(igSaved).toBeHidden();
  await expect(igAdd).toBeVisible();

  await page.locator("#qr-print").click();
  await expect.poll(prints).toBe(3);
  await expect(page.locator("#main")).toHaveClass(/printing-codes/);
  await page.emulateMedia({ media: "print" });
  await expect(secPlaque).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#main")).not.toHaveClass(/printing-codes/);
});

test("qr codes page commits Instagram to repo when publishing is enabled", async ({
  page,
}) => {
  let repoInstagram = "";
  let finishLoad = () => {};
  const loading = new Promise<void>((r) => {
    finishLoad = r;
  });
  let finishSave = () => {};
  const waiting = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  const commits: Array<{
    message: string;
    files: Array<{ path: string; contentBase64: string }>;
  }> = [];
  await page.addInitScript(() => {
    window.sessionStorage.setItem("ADMIN_API_TOKEN", "test");
  });
  await page.route("**/api/commit*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (
      req.method() === "GET" &&
      url.searchParams.get("path") === "src/content/instagram.txt"
    ) {
      await loading;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ content: repoInstagram }),
      });
    }
    if (req.method() === "POST") {
      const body = req.postDataJSON() as {
        message: string;
        files: Array<{ path: string; contentBase64: string }>;
      };
      expect(req.postDataJSON().expected).toEqual({
        "src/content/instagram.txt": repoInstagram,
      });
      commits.push(body);
      const igFile = body.files.find(
        (f) => f.path === "src/content/instagram.txt",
      );
      if (igFile !== undefined) {
        await waiting;
        repoInstagram = Buffer.from(igFile.contentBase64, "base64").toString(
          "utf8",
        );
      }
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, commit: "abc123" }),
      });
    }
    return route.continue();
  });

  await page.route("**/api/commit*", (r) => r.fulfill({ status: 503 }), {
    times: 1,
  });
  await page.goto("/admin/qr-codes");
  await expect(page.locator("#plaque-print")).toHaveText(
    "Retry loading plaque",
  );
  await expect(page.locator("#plaque-pdf")).toBeDisabled();
  await page.locator("#plaque-print").click();
  await expect(page.locator("#plaque-print")).toBeDisabled();
  await expect(page.locator("#plaque-pdf")).toBeDisabled();
  finishLoad();
  await expect(page.locator("#plaque-print")).toBeEnabled();
  await expect(page.locator("#plaque-pdf")).toBeEnabled();
  await page.locator("#plaque-ig-add").click();
  await page.locator("#plaque-ig-input").fill("@barbarastraka");
  await page.locator("#plaque-ig-save").click();
  try {
    await expect(page.locator("#plaque-ig-input")).toBeDisabled();
  } finally {
    finishSave();
  }

  await expect(page.locator("#plaque-ig-saved")).toBeVisible();
  await expect(page.locator("#plaque-ig-add")).toBeHidden();
  expect(commits).toHaveLength(1);
  expect(commits[0]?.message).toBe("Update Instagram handle");
  expect(commits[0]?.files[0]?.path).toBe("src/content/instagram.txt");
  expect(repoInstagram).toBe("@barbarastraka\n");

  // Reloading fetches the latest saved Instagram handle before rebuild finishes.
  await page.reload();
  await expect(page.locator("#plaque-ig-link")).toContainText("@barbarastraka");
  await expect(page.locator("#plaque-ig-card")).toBeVisible();
  await expect(page.locator("#plaque-ig-add")).toBeHidden();

  // Only Remove can clear a saved account. A partial URL must not
  // silently become a different username on Save or on the printed card.
  await page.locator("#plaque-ig-edit").click();
  for (const partial of [
    "@",
    "",
    "https",
    "www",
    "https://www.instagram.com/share/reel/XYZ987/",
  ]) {
    await page.locator("#plaque-ig-input").fill(partial);
    await page.locator("#plaque-ig-save").click();
    await expect(page.locator("#plaque-ig-error")).toBeVisible();
    await expect(page.locator("#plaque-ig-card")).toBeHidden();
    await expect(page.locator("#plaque-pdf")).toBeDisabled();
  }
  expect(commits).toHaveLength(1);
  await page.locator("#plaque-ig-cancel").click();
  await expect(page.locator("#plaque-ig-card-link")).toHaveText(
    "@barbarastraka",
  );
  await expect(page.locator("#plaque-pdf")).toBeEnabled();
  await page.locator("#plaque-ig-remove").click();
  await expect(page.locator("#plaque-ig-add")).toBeVisible();
  expect(commits).toHaveLength(2);
  expect(commits[1]?.message).toBe("Remove Instagram handle");
  expect(repoInstagram).toBe("");
});

test("deleting the last search match below the search threshold unlocks reordering", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const files = Object.fromEntries(
    Array.from({ length: 11 }, (_, i) => [i + ".md", stubMd("Painting " + i)]),
  );
  files["removed.md"] = stubMd(
    "Removed",
    `trash: true\ntrashedAt: "${new Date().toISOString().slice(0, 10)}"\n`,
  );
  files["kept.md"] = stubMd("Kept", "trash: true\n");
  await stubPaintingFiles(page, files);
  await page.clock.install();
  await page.goto("/admin");
  const search = page.locator("#collection-search");
  await search.fill("Removed");
  // Empty trash would also delete Kept, even though she can't see it.
  await expect(page.locator(".row-empty")).toBeHidden();
  await page.locator(".row-del[data-purge]:visible").click();
  await confirmDeletion(page);
  await expect(search).toBeHidden();
  await expect(search).toHaveValue("");
  await expect(page.locator(".row-card")).toHaveCount(12);
  await expect(page.locator(".trash-fold")).not.toHaveAttribute("open", "");
  await page.locator(".trash-fold summary").click();
  await expect(page.locator(".row-empty")).toBeVisible();
  await expect(page.locator(".trash-fold .row-title")).toHaveText("Kept");
  expect(
    await page
      .locator(".row-card")
      .first()
      .evaluate((el) =>
        el.dispatchEvent(
          new DragEvent("dragstart", { bubbles: true, cancelable: true }),
        ),
      ),
  ).toBe(true);
});

test("a long collection gets a search box that filters every group", async ({
  page,
}) => {
  // Practice rows push the list past the point where scrolling is a chore.
  await page.addInitScript(() => {
    const upserts: Record<string, unknown> = {};
    const names = ["Bow River", "Rivière Rouge", "Canola", "Chinook Arch"];
    for (let i = 0; i < 14; i += 1) {
      const title = `${names[i % names.length] ?? ""} ${i + 1}`;
      const slug = `search-${i + 1}`;
      upserts[slug] = {
        slug,
        title,
        price: 100,
        sold: i % 3 === 0,
        alt: "",
        description: "",
        widthIn: "",
        heightIn: "",
        depthIn: "",
        medium: "",
        draft: false,
      };
    }
    window.localStorage.setItem(
      "studio-practice-v1",
      JSON.stringify({ upserts, deletes: [] }),
    );
  });
  await page.goto("/admin");
  const search = page.locator("#collection-search");
  await expect(search).toBeVisible();
  const visible = page.locator("#edit-list .row-card:visible");
  // A matching search takes precedence even if Sold is still closing.
  const sold = page.locator('details[data-group="sold"]');
  await sold.locator("summary").click();
  await search.fill("riviere");
  await sold.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished));
  });
  await expect(visible).toHaveCount(4);
  for (const title of await visible.locator(".row-del").all())
    expect(await title.getAttribute("data-title")).toMatch(/^Rivière Rouge/);
  await expect(sold).toHaveAttribute("open", "");
  await search.fill("nothing like this");
  await expect(visible).toHaveCount(0);
  await expect(page.locator("#collection-search-none")).toBeVisible();
  await search.fill("");
  await expect(page.locator("#collection-search-none")).toBeHidden();
  await expect(sold).not.toHaveAttribute("open", "");
  await sold.locator("summary").click();
  expect(await visible.count()).toBeGreaterThan(12);
});

test("saving after the sign-in runs out says so in plain words", async ({
  page,
}) => {
  // A stored token skips practice mode, so the save reaches the API.
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await stubPaintingFiles(page);
  await page.route("**/api/commit*", async (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "Unauthorized" }),
        })
      : route.fallback(),
  );
  await page.goto("/admin/paintings/first-thaw");
  await expect(page.locator("#main")).toHaveAttribute(
    "data-studio-wired",
    /edit/,
  );
  await page.locator("#de-title").fill("First Thaw, Again");
  await page.locator("#de-save").click();
  // A rename rebuilds the wall preview before saving, slow on CI runners.
  await expect(page.locator("#de-status")).toContainText(
    "Your sign-in has run out",
    { timeout: 20_000 },
  );
  await expect(page.locator("#de-status")).not.toContainText("Unauthorized");
});

test("the studio warns ahead of the GitHub key's last day", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await stubPaintingFiles(page);
  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await page.route("**/api/commit*", async (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ json: { files: ["first-thaw.md"], keyExpires: soon } })
      : route.fallback(),
  );
  await page.goto("/admin");
  await expect(page.locator("#key-note")).toContainText("saving stops on");
  await expect(page.locator("#key-note")).toContainText("Ask Chris");
});

test("a refused GitHub key reads as that, not a connection problem", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  await page.route("**/api/commit*", async (route) =>
    route.fulfill({
      status: 503,
      json: {
        error:
          "Saving is paused: GitHub turned the site away. Ask Chris to fix it — nothing you've saved is lost.",
        code: "github-key",
      },
    }),
  );
  await page.goto("/admin");
  await expect(page.locator("#edit-list")).toContainText(
    "GitHub turned the site away",
  );
  await expect(page.locator("#edit-list")).not.toContainText("connection");
  await expect(page.locator("#key-note")).toBeHidden();
  // Exactly the same paintings as the original HTML. Retry must replace
  // the error even when there is no newer collection to display.
  await stubPaintingFiles(page);
  await page.locator("#collection-refresh").click();
  await expect(page.locator("#edit-list .row-card")).toHaveCount(
    Object.keys(paintingFiles).length,
  );
  await expect(page.locator("#collection-refresh")).toBeHidden();
});

test("the email list shows everyone and adds or removes in plain words", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  let people = [
    {
      email: "ada@resend.dev",
      unsubscribed: false,
      createdAt: "2026-10-01 10:00:00+00",
    },
    {
      email: "bo@resend.dev",
      unsubscribed: true,
      createdAt: "2026-10-02 10:00:00+00",
    },
  ];
  const posts: Array<Record<string, string>> = [];
  const delayed: Route[] = [];
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/collectors*", async (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      if (people.length === 1) {
        delayed.push(route);
        return;
      }
      await route.fulfill({
        json: {
          total: people.filter((p) => !p.unsubscribed).length,
          contacts: people,
        },
      });
      return;
    }
    const body = req.postDataJSON() as Record<string, string>;
    posts.push(body);
    if (body["action"] === "invite") await hold;
    if (body["action"] === "remove")
      people = people.filter((p) => p.email !== body["email"]);
    await route.fulfill({
      status: body["action"] === "invite" ? 201 : 200,
      json: { ok: true, emailed: true },
    });
  });
  await page.goto("/admin/email");
  await expect(page.locator("#list-summary")).toHaveText(
    "1 person gets your emails, and 1 unsubscribed.",
  );
  const rows = page.locator("#list-people li");
  await expect(rows).toHaveCount(2);
  // Newest first.
  await expect(rows.nth(0)).toContainText("bo@resend.dev");
  await expect(rows.nth(0)).toContainText("unsubscribed");
  await expect(rows.nth(1)).toContainText("ada@resend.dev");
  await expect(rows.nth(1)).toContainText("joined Oct 1, 2026");

  await page.locator("#list-add-email").fill("new@resend.dev");
  await page.locator("#list-add-send").click();
  await expect.poll(() => posts.length).toBe(1);
  await expect(page.locator("#list-add-email")).not.toBeEditable();
  release();
  await expect(page.locator("#list-add-email")).toBeEditable();
  await expect(page.locator("#list-status")).toHaveText(
    "Sent. new@resend.dev joins when they tap the link in that email.",
  );
  expect(posts[0]).toEqual({ action: "invite", email: "new@resend.dev" });

  page.once("dialog", (d) => void d.accept());
  await rows.nth(1).getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#list-status")).toHaveText(
    "Removed ada@resend.dev.",
  );
  await expect(rows).toHaveCount(1);
  expect(posts[1]).toEqual({ action: "remove", email: "ada@resend.dev" });
  await expect.poll(() => delayed.length).toBe(1);
  await expect(page.locator("#list-summary")).toHaveText(
    "0 people get your emails, and 1 unsubscribed.",
  );
  const older = [...people];
  page.once("dialog", (d) => void d.accept());
  await rows.first().getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#list-summary")).toContainText("Nobody yet");
  const finished = page.waitForEvent(
    "requestfinished",
    (req) => req === delayed[0]?.request(),
  );
  await delayed[0]?.fulfill({ json: { total: 0, contacts: older } });
  await finished;
  await expect(rows).toHaveCount(0);
  await expect(page.locator("#list-summary")).toContainText("Nobody yet");
});

test("a big email list pages 10 at a time and searches everyone", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("ADMIN_API_TOKEN", "test"),
  );
  const contacts = Array.from({ length: 25 }, (_, i) => ({
    email: `fan${i}@resend.dev`,
    unsubscribed: false,
    createdAt: `2026-01-01 00:00:${String(i).padStart(3, "0")}+00`,
  }));
  await page.route("**/api/collectors*", (route) =>
    route.fulfill({ json: { total: contacts.length, contacts } }),
  );
  await page.goto("/admin/email");
  const rows = page.locator("#list-people li");
  await expect(rows).toHaveCount(10);
  // Newest first.
  await expect(rows.first()).toContainText("fan24@resend.dev");
  const range = page.locator("#list-range");
  await expect(range).toHaveText("1–10 of 25");
  await expect(page.locator("#list-newer")).toBeDisabled();
  await page.locator("#list-older").click();
  await expect(range).toHaveText("11–20 of 25");
  await page.locator("#list-older").click();
  await expect(range).toHaveText("21–25 of 25");
  await expect(rows).toHaveCount(5);
  await expect(page.locator("#list-older")).toBeDisabled();
  // Search reaches everyone and starts back at the first page.
  await expect(page.locator("#list-search")).toBeVisible();
  await page.locator("#list-search").fill("fan3@");
  await expect(rows).toHaveCount(1);
  await expect(page.locator("#list-pager")).toBeHidden();
  await expect(rows).toContainText(["fan3@resend.dev"]);
  const who = page.locator("#list-people .who");
  await expect(who).toHaveCSS("filter", /blur\(/);
  // A tap shows it and keeps it shown after the pointer leaves.
  await who.click();
  await page.mouse.move(0, 0);
  await expect(who).toHaveCSS("filter", "none");
  await who.click();
  // No programmatic blur. The second tap must hide the address even
  // while the browser leaves the button focused or hovered.
  await expect(who).toHaveAttribute("aria-pressed", "false");
  await expect(who).toHaveCSS("filter", /blur\(/);
});

test("a pending removal survives search changes and Send checks the smaller list", async ({
  page,
}) => {
  const contacts = Array.from({ length: 12 }, (_, i) => ({
    email: `item${i}@local.test`,
    unsubscribed: false,
    createdAt: "2026-01-01",
  }));
  const removals: Route[] = [];
  const counts: Route[] = [];
  await page.route("**/api/collectors*", (route) => {
    if (route.request().method() === "POST") {
      removals.push(route);
      return;
    }
    if (!route.request().url().includes("?list=1")) {
      counts.push(route);
      return;
    }
    return route.fulfill({ json: { total: contacts.length, contacts } });
  });
  await page.goto("/admin/email");
  const search = page.locator("#list-search");
  const send = page.locator("#email-send");
  const remove = page.locator("#list-people .list-remove");
  await search.fill("item11@");
  page.once("dialog", (d) => void d.accept());
  await remove.click();
  await expect.poll(() => removals.length).toBe(1);
  await search.fill("");
  await search.fill("item11@");
  await expect(remove).toBeDisabled();
  await expect(send).toBeDisabled();
  contacts.pop();
  await removals[0]?.fulfill({ json: { ok: true } });
  // Removing the only match takes the list under the search threshold.
  await expect(page.locator("#list-summary")).toContainText("11 people");
  await expect(search).toBeHidden();
  await expect(search).toHaveValue("");
  await expect(page.locator("#list-people li")).toHaveCount(10);
  await expect(page.locator("#list-range")).toHaveText("1–10 of 11");
  await expect(page.locator("#list-status")).toHaveText(
    "Removed item11@local.test.",
  );
  await send.click();
  await expect.poll(() => counts.length).toBe(1);
  await expect(remove.first()).toBeDisabled();
  const question = page.waitForEvent("dialog");
  await counts[0]?.fulfill({ json: { total: contacts.length } });
  const dialog = await question;
  await dialog.dismiss();
  expect(dialog.message()).toBe(
    "This will email 11 subscribers. Are you sure?",
  );
  await expect(remove.first()).toBeEnabled();
});

test("returning to Email waits for unfinished changes and retries an unseen receipt safely", async ({
  page,
}) => {
  const contacts = ["one", "two"].map((name) => ({
    email: `${name}@local.test`,
    unsubscribed: false,
    createdAt: "2026-01-01",
  }));
  const removals: Route[] = [];
  const sends: Route[] = [];
  await page.route("**/api/collectors*", (route) => {
    if (route.request().method() === "POST") {
      removals.push(route);
      return;
    }
    return route.fulfill({ json: { total: contacts.length, contacts } });
  });
  await page.route("**/api/notify", (route) => {
    sends.push(route);
  });
  page.on("dialog", (dialog) => void dialog.accept());
  const revisit = async () => {
    await page.locator('.site-nav a.sec[href="/admin/guide"]').click();
    await expect(page.locator("#sec-info")).toBeVisible();
    await page.locator('.site-nav a.sec[href="/admin/email"]').click();
  };
  await page.goto("/admin/email");
  const remove = page.locator("#list-people .list-remove");
  const send = page.locator("#email-send");
  await remove.first().click();
  await expect.poll(() => removals.length).toBe(1);
  await revisit();
  await expect(remove.first()).toBeDisabled();
  await expect(send).toBeDisabled();
  contacts.shift();
  await removals[0]?.fulfill({ json: { ok: true } });
  await expect(remove).toHaveCount(1);
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  await revisit();
  await expect(send).toBeDisabled();
  const receipt = { emailed: true, emailTotal: 1 };
  await sends[0]?.fulfill({ json: receipt });
  await expect(send).toBeEnabled();
  await expect(page.locator("#email-status")).toBeEmpty();
  await send.click();
  await expect.poll(() => sends.length).toBe(2);
  expect(sends[1]?.request().postDataJSON()).toEqual(
    sends[0]?.request().postDataJSON(),
  );
  await sends[1]?.fulfill({ json: { ...receipt, repeat: true } });
  await expect(page.locator("#email-status")).toContainText("No second copy");
  // After a visible receipt, the same wording can be used for a future send.
  await send.click();
  await expect.poll(() => sends.length).toBe(3);
  expect(sends[2]?.request().postDataJSON().sendId).not.toBe(
    sends[1]?.request().postDataJSON().sendId,
  );
  await sends[2]?.fulfill({ json: receipt });
  await expect(page.locator("#email-status")).toHaveText(
    "Emailed 1 subscriber.",
  );
});

test.describe("metrics on a touch screen", () => {
  test.use({ hasTouch: true });
  test("metrics show last visit's numbers at once, then refresh", async ({
    page,
  }) => {
    const metrics = (visits: number) => ({
      days: [{ date: "2026-10-01", visits, views: visits }],
      visits,
      views: visits,
      visitsBefore: 0,
      paintings: [],
      sources: [{ name: "Direct", visits }],
      places: [],
      devices: [],
    });
    let answer = metrics(120);
    let release: () => void = () => {};
    let hold: Promise<void> = Promise.resolve();
    await page.route("**/api/analytics*", async (route) => {
      await hold;
      await route.fulfill({ json: { views: [], metrics: answer } });
    });
    await page.goto("/admin/metrics");
    await expect(page.locator("#stats-total")).toHaveText("120");
    // Next visit: Cloudflare is slow, so the saved 120 shows meanwhile.
    answer = metrics(130);
    hold = new Promise((r) => (release = r));
    await page.reload();
    await expect(page.locator("#stats-total")).toHaveText("120");
    await expect(page.locator("#stats-period")).toContainText("Updating");
    await page.locator("#stats-bars .hit").first().tap();
    await expect(page.locator("#stats-chart-label")).toContainText(
      "120 visits",
    );
    release();
    await expect(page.locator("#stats-total")).toHaveText("130");
    await expect(page.locator("#stats-chart-label")).toContainText(
      "130 visits",
    );
    await expect(page.locator("#stats-bars .bar.on")).toHaveCount(1);
    // Retry one failed read in place without losing the list.
    await page.route(
      "**/api/analytics*",
      (route) => route.fulfill({ status: 503, json: {} }),
      { times: 1 },
    );
    await page.reload();
    await expect(page.locator("#stats-note")).toContainText("Couldn't load");
    await expect(page.locator("#stats-body")).toContainText("First Thaw");
    answer = metrics(140);
    await page.locator("#stats-retry").tap();
    await expect(page.locator("#stats-total")).toHaveText("140");
    await expect(page.locator("#stats-retry")).toBeHidden();
    await expect(page.locator("#stats-note")).toBeEmpty();
    // A failed refresh must clear saved numbers and the loading indicator.
    for (const status of [401, 200]) {
      await page.route(
        "**/api/analytics*",
        (route) =>
          route.fulfill({ status, json: { views: [], unconfigured: true } }),
        { times: 1 },
      );
      await page.reload();
      await expect(page.locator("#stats-total")).toHaveText("—");
      await expect(page.locator("#stats-note")).toContainText(
        status === 401 ? "sign-in" : "available",
      );
      await expect(page.locator("#stats-chart")).toBeHidden();
      await expect(page.locator("#stats-sources")).toBeHidden();
    }
    // An expired sign-in must not show the last visit again on reload.
    hold = new Promise((r) => (release = r));
    await page.reload();
    await expect(page.locator("#stats-total")).toHaveText("…");
    release();
    await expect(page.locator("#stats-total")).toHaveText("140");
  });
});
