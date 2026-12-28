import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { publicationIds } from "../../scripts/send-scheduled-alerts.mjs";
import { publishDueFiles } from "../../scripts/publish-due.mjs";

/** The hourly job publishes scheduled drafts nobody opened the studio
 * for, by the studio's calendar, not the server's. */

const md = (title, extra) =>
  `---\ntitle: "${title}"\nprice: 100.00\n${extra}---\n\nBody.\n`;

describe("scheduled publish", () => {
  it("publishes only due drafts, leaving the rest byte for byte", async () => {
    const dir = await mkdtemp(join(tmpdir(), "publish-due-"));
    try {
      const files = {
        "due.md": md("Due", 'draft: true\npublishOn: "2026-10-03"\n'),
        "overdue.md": md("Overdue", 'draft: true\npublishOn: "2026-09-01"\n'),
        "later.md": md("Later", 'draft: true\npublishOn: "2026-10-04"\n'),
        "unscheduled.md": md("Unscheduled", "draft: true\n"),
        "trashed.md": md(
          "Trashed",
          'draft: true\npublishOn: "2026-09-01"\ntrash: true\n',
        ),
        "live.md": md("Live", "draft: false\n"),
      };
      for (const [name, text] of Object.entries(files)) {
        await writeFile(join(dir, name), text);
      }
      const { titles } = await publishDueFiles(dir, "2026-10-03");
      assert.deepEqual(titles, ["Due", "Overdue"]);
      for (const name of ["due.md", "overdue.md"]) {
        const text = await readFile(join(dir, name), "utf8");
        assert.match(text, /^draft: false$/m);
        assert.doesNotMatch(text, /^publishOn:/m);
      }
      for (const name of [
        "later.md",
        "unscheduled.md",
        "trashed.md",
        "live.md",
      ]) {
        assert.equal(await readFile(join(dir, name), "utf8"), files[name]);
      }
      // A second run finds nothing left to do.
      assert.deepEqual((await publishDueFiles(dir, "2026-10-03")).titles, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it("announces only newly published, opted-in paintings from the actual commit", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "gallery-git-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd });
  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@local.invalid",
      "-c",
      "commit.gpgSign=false",
      "commit",
      "-qm",
      "Save",
    );
  };
  git("init", "-q");
  const dir = join(cwd, "src/content/paintings");
  await mkdir(dir, { recursive: true });
  for (const title of ["Moon", "Lake", "Quiet"]) {
    const choice = title === "Quiet" ? "" : 'alertOnPublish: "email"\n';
    await writeFile(
      join(dir, title + ".md"),
      md(title, 'draft: true\npublishOn: "2026-10-03"\n' + choice),
    );
  }
  commit();
  await publishDueFiles(dir, "2026-10-03");
  await writeFile(join(dir, "New.md"), md("New", 'announcementId: "direct"\n'));
  commit();
  const ids = publicationIds("HEAD^", cwd);
  assert.equal(ids.length, 3);
  assert.ok(ids.includes("direct"));
  assert.doesNotMatch(
    await readFile(join(dir, "Quiet.md"), "utf8"),
    /announcementId/,
  );
  assert.deepEqual((await publishDueFiles(dir, "2026-10-04")).titles, []);
  await writeFile(
    join(dir, "New.md"),
    md("New", 'announcementId: "direct"\nsold: true\n'),
  );
  commit();
  assert.deepEqual(publicationIds("HEAD^", cwd), []);
  assert.deepEqual(publicationIds("HEAD~2", cwd), ids);
});
