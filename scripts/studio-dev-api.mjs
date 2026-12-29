import {
  titleConflict,
  titleConflictMessage,
} from "../src/lib/painting-titles.ts";
/**
 * Local studio backend for `pnpm dev:studio`. It serves the same
 * /api/commit and /api/photo contract as the Pages Functions, backed by the
 * working tree instead of GitHub. Writes become uncommitted files, which
 * `pnpm studio:reset` reverts. Dev only.
 *
 * Handlers are plain Request/Response functions over a repo root, so unit
 * tests can drive them with a temp dir and no socket.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import {
  eligibleTrash,
  scheduleError,
  unversionedReplacement,
} from "../src/lib/painting-edit.ts";
import { dirname, resolve, sep } from "node:path";

import {
  BANNER_PATH,
  isSetting,
  settingConflict,
  translationSource,
} from "../src/lib/studio-settings.ts";
const PAINTINGS_DIR = "src/content/paintings";

/** Translation files, Instagram handle, and language setting read back like paintings. */
const READABLE_FILE =
  /^(src\/content\/paintings\/[A-Za-z0-9][A-Za-z0-9 _.-]*\.md|src\/content\/translations\/[A-Za-z0-9][A-Za-z0-9 _.-]*\.json|src\/content\/languages\.json|src\/content\/instagram\.txt)$/;

/** Repo paths the studio may write or delete. Keep in sync with
 * functions/_lib/gallery-paths.ts. */
const GALLERY_PATH =
  /^(src\/content\/paintings\/[A-Za-z0-9][A-Za-z0-9 _.-]*\.(md|jpg|jpeg|png|webp|heic)|src\/content\/announcement\.txt|src\/content\/instagram\.txt|src\/content\/languages\.json|src\/content\/translations\/[A-Za-z0-9][A-Za-z0-9 _.-]*\.json|public\/models\/[A-Za-z0-9][A-Za-z0-9 _.-]*\.(glb|usdz))$/i;

const PHOTO_FILE =
  /^src\/content\/paintings\/[A-Za-z0-9][A-Za-z0-9 _.-]*\.(jpg|jpeg|png|webp|heic)$/i;

const MAX_FILES = 100;

const IMAGE_TYPE = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
};

const MAX_BASE64 = 24_000_000;

function json(data, init) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
}

/** Extra check behind the regex allowlists that a path stays inside root. */
function withinRoot(root, rel) {
  const resolved = resolve(root, rel);
  return resolved === root || resolved.startsWith(root + sep) ? resolved : null;
}

async function readText(abs) {
  try {
    return await readFile(abs, "utf8");
  } catch {
    return null;
  }
}

export function createStudioDevApi(root) {
  async function handleCommitGet(req) {
    const url = new URL(req.url);
    const path = url.searchParams.get("path");
    if (path !== null) {
      if (!READABLE_FILE.test(path))
        return json({ error: "Unknown file" }, { status: 400 });
      const abs = withinRoot(root, path);
      const content = abs === null ? null : await readText(abs);
      if (content === null)
        return json({ error: "Unknown file" }, { status: 400 });
      return json({ content });
    }
    try {
      return json({ announcement: await readSetting(BANNER_PATH) });
    } catch {
      return json({ error: "Couldn’t load the banner." }, { status: 500 });
    }
  }

  async function readSetting(path) {
    try {
      return await readFile(resolve(root, path), "utf8");
    } catch (err) {
      if (err.code === "ENOENT") return path === BANNER_PATH ? "" : null;
      throw err;
    }
  }

  async function handleCommitPut() {
    const abs = withinRoot(root, PAINTINGS_DIR);
    if (abs === null)
      return json(
        { error: "Refusing to list outside the gallery" },
        { status: 400 },
      );
    let files;
    try {
      files = (await readdir(abs)).filter((f) => f.endsWith(".md"));
    } catch {
      return json(
        { error: "Couldn't list the paintings folder" },
        { status: 500 },
      );
    }
    return json({ files });
  }

  async function handleCommitPost(req) {
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null) {
      return json({ error: "Invalid JSON" }, { status: 400 });
    }
    const message =
      typeof body.message === "string" ? body.message.trim().slice(0, 200) : "";
    const inputs = Array.isArray(body.files) ? body.files : [];
    const deletes = Array.isArray(body.delete) ? body.delete : [];
    const deletePaths = [];
    for (const d of deletes) {
      if (typeof d !== "string" || !GALLERY_PATH.test(d)) {
        return json(
          { error: `Refusing to delete outside the gallery: ${String(d)}` },
          { status: 400 },
        );
      }
      deletePaths.push(d);
    }
    if (
      message === "" ||
      inputs.length + deletePaths.length === 0 ||
      inputs.length + deletePaths.length > MAX_FILES
    ) {
      return json(
        { error: `A message and 1–${MAX_FILES} files are required` },
        { status: 400 },
      );
    }
    const writes = [];
    const changes = [];
    for (const input of inputs) {
      if (
        typeof input !== "object" ||
        input === null ||
        typeof input.path !== "string" ||
        typeof input.contentBase64 !== "string"
      ) {
        return json(
          { error: "Each file needs a path and base64 content" },
          { status: 400 },
        );
      }
      if (!GALLERY_PATH.test(input.path)) {
        return json(
          { error: `Refusing to write outside the gallery: ${input.path}` },
          { status: 400 },
        );
      }
      if (input.contentBase64.length > MAX_BASE64) {
        return json(
          { error: `${input.path} is too large (24MB base64 cap)` },
          { status: 400 },
        );
      }
      let bytes;
      try {
        bytes = Buffer.from(input.contentBase64, "base64");
      } catch {
        return json(
          { error: `${input.path} is not valid base64` },
          { status: 400 },
        );
      }
      const abs = withinRoot(root, input.path);
      if (abs === null) {
        return json(
          { error: `Refusing to write outside the gallery: ${input.path}` },
          { status: 400 },
        );
      }
      if (isSetting(input.path)) {
        try {
          if ((await readSetting(input.path)) !== body.expected?.[input.path])
            return json(
              { error: settingConflict(input.path) },
              { status: 409 },
            );
        } catch {
          return json(
            { error: "Couldn’t check the saved setting." },
            { status: 500 },
          );
        }
      }
      if (/\.md$/i.test(input.path)) {
        let current;
        try {
          current = await readFile(abs, "utf8");
        } catch (err) {
          if (err.code !== "ENOENT")
            return json(
              { error: "Couldn't check the saved painting." },
              { status: 500 },
            );
          current = null;
        }
        if (current !== body.expected?.[input.path])
          return json(
            {
              error:
                "The painting changed. Check the latest copy before trying again.",
            },
            { status: 409 },
          );
        const after = bytes.toString("utf8");
        if (unversionedReplacement(current, after, inputs))
          return json(
            { error: "Reload this painting before replacing its photo." },
            { status: 409 },
          );
        const problem = scheduleError(current, after);
        if (problem) return json({ error: problem }, { status: 400 });
        changes.push({ path: input.path, before: current, after });
      }
      writes.push({ abs, bytes });
    }
    for (const d of deletePaths) {
      if (isSetting(d))
        return json(
          { error: "Save the setting instead of deleting its file." },
          { status: 400 },
        );
      const abs = withinRoot(root, d);
      if (abs === null) {
        return json(
          { error: `Refusing to delete outside the gallery: ${d}` },
          { status: 400 },
        );
      }
      if (/\.md$/i.test(d)) {
        const purge = body.purge;
        if (
          writes.length ||
          typeof purge?.automatic !== "boolean" ||
          !eligibleTrash(
            await readText(abs),
            purge.snapshots?.[d],
            purge.automatic,
          )
        ) {
          return json(
            {
              error:
                "The trash has changed. Refresh the collection and try again.",
            },
            { status: 409 },
          );
        }
      }
    }
    try {
      for (const { path } of inputs) {
        const source = translationSource(path);
        if (!source || inputs.some((f) => f.path === source)) continue;
        if (
          typeof body.expected?.[source] !== "string" ||
          (await readSetting(source)) !== body.expected[source] ||
          (await readSetting(path)) !== body.expected[path]
        )
          return json(
            { error: "The words changed. Refresh the collection." },
            { status: 409 },
          );
      }
      const duplicate = await titleConflict(
        changes,
        async () => {
          try {
            return await readdir(resolve(root, PAINTINGS_DIR));
          } catch (err) {
            if (err.code === "ENOENT") return [];
            throw err;
          }
        },
        (path) => readText(resolve(root, path)),
      );
      if (duplicate)
        return json(
          { error: titleConflictMessage(duplicate) },
          { status: 409 },
        );
      for (const w of writes) {
        await mkdir(dirname(w.abs), { recursive: true });
        await writeFile(w.abs, w.bytes);
      }
      for (const d of deletePaths) {
        const abs = withinRoot(root, d);
        if (abs !== null) await rm(abs, { force: true });
      }
    } catch (err) {
      console.error(err);
      return json(
        { error: "Couldn't write to the working tree" },
        { status: 500 },
      );
    }
    return json({ ok: true, commit: "local" }, { status: 201 });
  }

  let pending = Promise.resolve();
  async function handleCommit(req) {
    if (req.method === "GET") return handleCommitGet(req);
    if (req.method === "PUT") return handleCommitPut();
    // Serialize the comparison and write for simultaneous local saves.
    if (req.method === "POST") {
      const result = pending.then(() => handleCommitPost(req));
      pending = result.catch(() => undefined);
      return result;
    }
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  /**
   * Presence probe. The studio calls this to choose between the practice
   * overlay and saving through this backend. Production has no such route,
   * so only this server answers `{ local: true }`.
   */
  async function handleProbe() {
    return json({ local: true });
  }

  async function handlePhoto(req) {
    if (req.method !== "GET") {
      return json({ error: "Method not allowed" }, { status: 405 });
    }
    const path = new URL(req.url).searchParams.get("path") ?? "";
    if (!PHOTO_FILE.test(path))
      return json({ error: "Unknown photo" }, { status: 400 });
    const abs = withinRoot(root, path);
    if (abs === null) return json({ error: "Unknown photo" }, { status: 400 });
    let bytes;
    try {
      bytes = await readFile(abs);
    } catch {
      return json({ error: "Unknown photo" }, { status: 400 });
    }
    const ext = (path.split(".").pop() ?? "jpg").toLowerCase();
    return new Response(bytes, {
      headers: { "content-type": IMAGE_TYPE[ext] ?? "image/jpeg" },
    });
  }

  return { handleCommit, handlePhoto, handleProbe };
}
