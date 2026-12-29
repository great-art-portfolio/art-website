import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "../../functions/api/commit.ts";
import { api } from "../../src/lib/api.ts";
import { todayKey } from "../../src/lib/painting-edit.ts";

/** Saves reach GitHub as real files: text inline in the tree, photos and
 * models as base64 blobs passed through untouched. */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = { GITHUB_TOKEN: "k", GITHUB_REPO: "o/r" };
const b64 = (s) => Buffer.from(s).toString("base64");

function stubGitHub({ content, moved = false, others = {} } = {}) {
  const calls = { blobs: [], trees: [], refs: [], updates: 0 };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    if (u.includes("/contents/")) {
      calls.refs.push(new URL(u).searchParams.get("ref"));
      const path = decodeURIComponent(new URL(u).pathname);
      if (path.endsWith("/contents/src/content/paintings"))
        return Response.json(Object.keys(others).map((name) => ({ name })));
      const other = others[path.split("/").at(-1)];
      if (other) return new Response(other);
      return new Response(content, {
        status: content === undefined ? 404 : 200,
      });
    }
    if (u.includes("/git/ref/heads/"))
      return Response.json({ object: { sha: "base" } });
    if (u.endsWith("/git/commits/base"))
      return Response.json({ tree: { sha: "t0" } });
    if (u.endsWith("/git/blobs")) {
      calls.blobs.push(body);
      return Response.json({ sha: `b${calls.blobs.length}` });
    }
    if (u.endsWith("/git/trees")) {
      calls.trees.push(body);
      return Response.json({ sha: "t1" });
    }
    if (u.endsWith("/git/commits")) return Response.json({ sha: "c1" });
    if (u.includes("/git/refs/heads/")) {
      calls.updates++;
      return moved
        ? new Response("not a fast forward", { status: 422 })
        : Response.json({});
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  return calls;
}

const post = (body) =>
  onRequestPost({
    request: new Request("http://127.0.0.1:4331/api/commit", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    env,
  });

it("distinguishes an absent painting from an invalid or unconfigured read", async () => {
  const read = (path, config = env) =>
    onRequestGet({
      request: new Request(
        "http://127.0.0.1:4331/api/commit?path=" + encodeURIComponent(path),
      ),
      env: config,
    });
  stubGitHub();
  const painting = "src/content/paintings/first-thaw.md";
  const missing = await read(painting);
  const unavailable = await read(painting, {});
  assert.equal(missing.status, 404);
  assert.equal(unavailable.status, 400);
  assert.equal((await read("invalid")).status, 400);
  globalThis.fetch = async () => missing;
  assert.equal(await api.getPaintingFile(painting), null);
  globalThis.fetch = async () => unavailable;
  await assert.rejects(api.getPaintingFile(painting), { status: 400 });
});

describe("POST /api/commit", () => {
  it("protects both banner edits and removals through the final branch update", async () => {
    const path = "src/content/announcement.txt";
    const current = "starts: 2099-01-01\nNew show";
    for (const [content, expected, note, moved, status] of [
      [undefined, "", current, false, 201],
      [current, current, "", false, 201],
      [current, undefined, "", false, 409],
      [current, "Old show", "", false, 409],
      [current, "Old show", "Sunday", false, 409],
      [current, current, "Sunday", true, 409],
    ]) {
      const calls = stubGitHub({ content, moved });
      const res = await post({
        message: "Update banner",
        expected: { [path]: expected },
        files: [{ path, contentBase64: b64(note) }],
      });
      assert.equal(res.status, status);
      if (status === 409)
        assert.match((await res.json()).error, /banner changed/);
      assert.deepEqual(calls.refs, ["base"]);
      assert.equal(calls.updates, moved || status === 201 ? 1 : 0);
    }
  });
  it("protects languages and Instagram against stale tabs and branch races", async () => {
    for (const path of [
      "src/content/instagram.txt",
      "src/content/languages.json",
    ]) {
      for (const [expected, moved, status] of [
        ["old", false, 409],
        [undefined, false, 409],
        ["fresh", true, 409],
        ["fresh", false, 201],
      ]) {
        const calls = stubGitHub({ content: "fresh", moved });
        const res = await post({
          message: "Setting",
          expected: { [path]: expected },
          files: [{ path, contentBase64: b64("") }],
        });
        assert.equal(res.status, status);
        assert.deepEqual(calls.refs, ["base"]);
        assert.equal(calls.updates, expected === "fresh" ? 1 : 0);
      }
      assert.equal(
        (await post({ message: "Delete", delete: [path], files: [] })).status,
        400,
      );
    }
  });
  it("requires a fresh photo version when replacing the main image in place", async () => {
    const path = "src/content/paintings/lake.md";
    const md = (version) =>
      `---\ntitle: Lake\nimage: lake.jpg\n${version ? `photoVersion: "${version}"\n` : ""}---\n`;
    for (const [old, next, status] of [
      ["", "", 409],
      ["", "a", 201],
      ["a", "a", 409],
      ["a", "b", 201],
    ]) {
      const content = md(old);
      const calls = stubGitHub({ content });
      const res = await post({
        message: "Adjust photo",
        expected: { [path]: content },
        files: [
          { path, contentBase64: b64(md(next)) },
          { path: path.replace(".md", ".jpg"), contentBase64: b64("photo") },
        ],
      });
      assert.equal(res.status, status);
      assert.equal(calls.updates, status === 201 ? 1 : 0);
    }
  });
  it("rejects old tabs introducing a due date or rescheduling while unpublishing", async () => {
    const path = "src/content/paintings/lake.md";
    const md = (draft, date = "") =>
      `---\ntitle: "Lake"\ndraft: ${draft}\n${date ? `publishOn: "${date}"\n` : ""}---\n`;
    const overdue = md(true, "2001-01-01");
    for (const [content, after, status] of [
      [undefined, overdue, 400],
      [md(true), md(true, todayKey()), 400],
      [md(false), md(true, "2999-01-01"), 400],
      [md(false), md(true), 201],
      [md(true), md(true, "2999-01-01"), 201],
      [overdue, md(false), 201],
    ]) {
      const calls = stubGitHub({ content });
      const res = await post({
        message: "Save",
        expected: { [path]: content ?? null },
        files: [{ path, contentBase64: b64(after) }],
      });
      assert.equal(res.status, status);
      assert.equal(calls.updates, status === 201 ? 1 : 0);
    }
  });
  it("writes text inline and uploads photos as blobs", async () => {
    const calls = stubGitHub();
    const photo = b64("\xff\xd8\xff binary");
    const res = await post({
      message: "Add painting: Café",
      expected: { "src/content/paintings/cafe.md": null },
      files: [
        {
          path: "src/content/paintings/cafe.md",
          contentBase64: b64('title: "Café 🌸"\n'),
        },
        { path: "src/content/paintings/cafe.jpg", contentBase64: photo },
      ],
    });
    assert.equal(res.status, 201);
    const [md, jpg] = calls.trees[0].tree;
    assert.equal(md.content, 'title: "Café 🌸"\n');
    assert.equal(md.sha, undefined);
    assert.deepEqual(calls.blobs, [{ content: photo, encoding: "base64" }]);
    assert.equal(jpg.sha, "b1");
  });

  it("deletes only unchanged trash at the checked revision, without rebasing over a restore", async () => {
    const path = "src/content/paintings/ocean.md";
    const photo = "src/content/paintings/ocean.jpg";
    const restored = "---\ntitle: Ocean\nimage: ocean.jpg\n---\n";
    const trashed = restored.replace(
      "title:",
      "trash: true\ntrashedAt: 2020-01-01\ntitle:",
    );
    const purge = { automatic: true, snapshots: { [path]: trashed } };
    const body = { message: "Empty trash", delete: [path, photo], purge };
    const calls = stubGitHub({ content: restored });
    assert.equal((await post(body)).status, 409);
    assert.equal((await post({ ...body, purge: undefined })).status, 409);
    assert.equal(calls.trees.length, 0);
    const recent = trashed.replace(
      "2020-01-01",
      new Date().toISOString().slice(0, 10),
    );
    stubGitHub({ content: recent });
    assert.equal(
      (
        await post({
          ...body,
          purge: { automatic: true, snapshots: { [path]: recent } },
        })
      ).status,
      409,
    );
    const race = stubGitHub({ content: trashed, moved: true });
    assert.equal((await post(body)).status, 409);
    assert.deepEqual(race.refs, ["base"]);
    assert.equal(race.updates, 1);
    const ok = stubGitHub({ content: trashed });
    assert.equal((await post(body)).status, 201);
    assert.deepEqual(
      ok.trees[0].tree.map((f) => f.path),
      [path, photo],
    );
    // Replacing an obsolete photo during an edit is still possible.
    assert.equal(
      (
        await post({
          message: "Change photo",
          expected: { [path]: trashed },
          files: [{ path, contentBase64: b64(restored) }],
          delete: [photo],
        })
      ).status,
      201,
    );
  });

  it("stops stale edits, duplicate creates and branch races before they can overwrite a sale", async () => {
    const path = "src/content/paintings/ocean.md";
    const body = {
      message: "Save",
      files: [{ path, contentBase64: b64("sold: false") }],
    };
    const sale = stubGitHub({ content: "sold: true" });
    for (const expected of [
      undefined,
      { [path]: null },
      { [path]: "sold: false" },
    ]) {
      assert.equal((await post({ ...body, expected })).status, 409);
    }
    assert.equal(sale.trees.length, 0);
    const race = stubGitHub({ content: "sold: false", moved: true });
    assert.equal(
      (await post({ ...body, expected: { [path]: "sold: false" } })).status,
      409,
    );
    assert.deepEqual(race.refs, ["base"]);
    assert.equal(race.updates, 1);
  });

  it("checks creates and renames against the titles at the exact commit parent", async () => {
    const md = (title) => `---\ntitle: "${title}"\n---\n`;
    const path = "src/content/paintings/lake.md";
    for (const content of [undefined, md("Lake")]) {
      const calls = stubGitHub({
        content,
        others: { "hills.md": md("Café Hill") },
      });
      const result = await post({
        message: "Save",
        files: [{ path, contentBase64: b64(md("Cafe-Hill!")) }],
        expected: { [path]: content ?? null },
      });
      assert.equal(result.status, 409);
      assert.match((await result.json()).error, /already called/);
      assert.deepEqual(calls.refs, ["base", "base", "base"]);
      assert.equal(calls.trees.length, 0);
    }
  });

  it("accepts a big reorder of text files", async () => {
    stubGitHub({ content: "old" });
    const files = Array.from({ length: 40 }, (_, i) => ({
      path: `src/content/paintings/p${i}.md`,
      contentBase64: b64(`order: ${i}\n`),
    }));
    assert.equal(
      (
        await post({
          message: "Reorder gallery",
          files,
          expected: Object.fromEntries(files.map((f) => [f.path, "old"])),
        })
      ).status,
      201,
    );
  });

  it("caps photos and models per commit", async () => {
    stubGitHub();
    const files = Array.from({ length: 13 }, (_, i) => ({
      path: `src/content/paintings/p${i}.jpg`,
      contentBase64: b64("x"),
    }));
    assert.equal((await post({ message: "Too many", files })).status, 400);
  });

  it("refuses content that isn't base64", async () => {
    stubGitHub();
    const res = await post({
      message: "Bad",
      files: [{ path: "src/content/paintings/a.jpg", contentBase64: "%%%" }],
    });
    assert.equal(res.status, 400);
    const badLen = await post({
      message: "Bad len",
      files: [{ path: "src/content/paintings/a.md", contentBase64: "abc" }],
    });
    assert.equal(badLen.status, 400);
  });
});

it("translation catch-up checks both files at one revision and never rebases", async () => {
  for (const [source, file] of [
    ["src/content/paintings/night.md", "night.json"],
    ["src/content/paintings/announcement.md", "announcement.md.json"],
    ["src/content/announcement.txt", "announcement.json"],
  ]) {
    const path = "src/content/translations/" + file;
    for (const [english, basis, moved, status] of [
      ["old", null, false, 409],
      ["current", "old translations", false, 409],
      ["current", null, true, 409],
      ["current", null, false, 201],
    ]) {
      const calls = stubGitHub({
        moved,
        others: { [source.split("/").at(-1)]: "current" },
      });
      const res = await post({
        message: "Translate",
        files: [{ path, contentBase64: b64("{}") }],
        expected: { [source]: english, [path]: basis },
      });
      assert.equal(res.status, status);
      assert.deepEqual(
        calls.refs,
        english === "current" ? ["base", "base"] : ["base"],
      );
      assert.equal(calls.updates, moved || status === 201 ? 1 : 0);
    }
  }
});
