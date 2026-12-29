import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStudioDevApi } from "../../scripts/studio-dev-api.mjs";

const base = "http://127.0.0.1/api/";
const painting = "src/content/paintings/first-thaw.md";
const photo = "src/content/paintings/first-thaw.jpg";

describe("studio dev api", () => {
  let api, root;
  beforeEach(async (t) => {
    root = await mkdtemp(join(tmpdir(), "studio-dev-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    api = createStudioDevApi(root);
  });

  const read = (path) =>
    api.handleCommit(
      new Request(base + "commit?path=" + encodeURIComponent(path)),
    );
  const getPhoto = (path) =>
    api.handlePhoto(
      new Request(base + "photo?path=" + encodeURIComponent(path)),
    );
  const list = async () =>
    (
      await api.handleCommit(new Request(base + "commit", { method: "PUT" }))
    ).json();
  const commit = (
    files,
    remove = [],
    message = "Update gallery",
    purge,
    expected = { [painting]: null },
  ) =>
    api.handleCommit(
      new Request(base + "commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message,
          expected,
          files: Object.entries(files).map(([path, data]) => ({
            path,
            contentBase64: Buffer.from(data).toString("base64"),
          })),
          delete: remove,
          purge,
        }),
      }),
    );

  it("writes a painting and its binary photo, then removes both", async () => {
    const probe = await api.handleProbe();
    assert.deepEqual(await probe.json(), { local: true });
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]);

    assert.equal(
      (await commit({ [painting]: "First Thaw", [photo]: bytes })).status,
      201,
    );
    assert.deepEqual((await list()).files, ["first-thaw.md"]);
    const saved = await read(painting);
    assert.equal((await saved.json()).content, "First Thaw");
    const image = await getPhoto(photo);
    assert.equal(image.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
    const trashed = '---\ntitle: "First Thaw"\ntrash: true\n---\n';
    const purge = { automatic: false, snapshots: { [painting]: trashed } };
    const remove = () => commit({}, [painting, photo], "Delete", purge);
    assert.equal((await remove()).status, 409);
    assert.equal((await getPhoto(photo)).status, 200);
    assert.equal((await commit({ [painting]: trashed })).status, 409);
    assert.equal(
      (
        await commit({ [painting]: trashed }, [], "Trash", undefined, {
          [painting]: "First Thaw",
        })
      ).status,
      201,
    );
    assert.equal((await remove()).status, 201);
    assert.deepEqual((await list()).files, []);
    assert.equal((await read(painting)).status, 404);
    // A failed read is not evidence that a new upload can be retried.
    await mkdir(join(root, painting));
    assert.equal((await read(painting)).status, 500);
    assert.equal((await getPhoto(photo)).status, 400);
  });

  it("reads and clears the local banner and Instagram handle", async () => {
    const banner = async () =>
      (await api.handleCommit(new Request(base + "commit"))).json();
    const instagram = "src/content/instagram.txt";
    const path = "src/content/announcement.txt";
    assert.equal((await banner()).announcement, "");
    for (const [note, handle] of [
      ["Lilac Festival!", "@barbarastraka"],
      ["", ""],
    ]) {
      const before = (await banner()).announcement;
      const result = await commit(
        { [path]: note, [instagram]: handle },
        [],
        "Update banner",
        undefined,
        {
          [path]: before,
          [instagram]: before === "" ? null : "@barbarastraka",
        },
      );
      assert.equal(result.status, 201);
      const stale = await commit({ [path]: before }, [], "Old tab", undefined, {
        [path]: before,
      });
      assert.equal(stale.status, 409);
      assert.equal((await banner()).announcement, note);
      const oldHandle = handle === "" ? "@barbarastraka" : "";
      assert.equal(
        (
          await commit(
            { [instagram]: oldHandle },
            [],
            "Stale handle",
            undefined,
            { [instagram]: oldHandle },
          )
        ).status,
        409,
      );
      const saved = await read(instagram);
      assert.equal((await saved.json()).content, handle);
    }
  });

  it("refuses empty edits and paths outside the gallery", async () => {
    assert.equal((await commit({})).status, 400);
    assert.equal((await commit({ [painting]: "hi" }, [], "")).status, 400);
    for (const path of ["src/lib/site.ts", "../outside.md", "package.json"]) {
      assert.equal((await commit({ [path]: "x" })).status, 400, path);
      assert.equal((await read(path)).status, 400, path);
      assert.equal((await getPhoto(path)).status, 400, path);
    }
  });
});
