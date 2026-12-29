import {
  titleConflict,
  titleConflictMessage,
} from "../../src/lib/painting-titles";
import {
  commitFiles,
  gitConfig,
  headSha,
  isRefRace,
  githubKeyExpiry,
  listDir,
  readTextFile,
  type RepoFile,
} from "../_lib/github";
import {
  eligibleTrash,
  scheduleError,
  unversionedReplacement,
} from "../../src/lib/painting-edit";
import type { AppEnv } from "../_lib/env";
import { badRequest, githubFailure, json, requireAdmin } from "../_lib/http";
import { parseCommitBody } from "../_lib/validation";

import {
  BANNER_PATH,
  isSetting,
  settingConflict,
  translationSource,
} from "../../src/lib/studio-settings";
import { GALLERY_PATH, isReadableFile } from "../_lib/gallery-paths";

/** Text files go inline in the commit; everything else is one upload each,
 * which Workers' subrequest limit caps. */
const TEXT_FILE = /\.(md|txt|json)$/i;
const MAX_FILES = 100;
const MAX_BINARIES = 12;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Admin: reads the banner text, or one readable gallery file with ?path=
 * (painting .md, translation .json, languages.json, or instagram.txt). */
export const onRequestGet: PagesFunction<AppEnv> = async (context) => {
  const denied = await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  const config = gitConfig(context.env);
  if (config === null) return badRequest("GitHub publishing is not configured");
  const url = new URL(context.request.url);
  const path = url.searchParams.get("path");
  try {
    if (path !== null) {
      if (!isReadableFile(path)) return badRequest("Unknown file");
      const content = await readTextFile(config, path);
      if (content === null)
        return json({ error: "File not found" }, { status: 404 });
      return json({ content });
    }
    return json({
      announcement: (await readTextFile(config, BANNER_PATH)) ?? "",
    });
  } catch (err) {
    return githubFailure(err, undefined, {
      env: context.env,
      request: context.request,
      ...(typeof context.waitUntil === "function"
        ? { waitUntil: context.waitUntil.bind(context) }
        : {}),
    });
  }
};

/**
 * Admin: commits a batch of files (painting .md and photo, banner text,
 * Instagram handle, languages, translations, AR models) and deletes gallery
 * files. Each painting in files must have an expected[path] equal to the
 * original markdown, or null for a new file.
 * Cloudflare Pages rebuilds on push, so changes are live about a minute
 * later.
 */
export const onRequestPost: PagesFunction<AppEnv> = async (context) => {
  const denied = await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  const config = gitConfig(context.env);
  if (config === null) return badRequest("GitHub publishing is not configured");
  let raw: unknown;
  try {
    raw = (await context.request.json()) as unknown;
  } catch {
    return badRequest("Invalid JSON");
  }
  const body = parseCommitBody(raw);
  if (body === null) return badRequest("Invalid JSON");
  const message = body.message.trim().slice(0, 200);
  const inputs = body.inputs;
  const deletePaths: string[] = [];
  for (const d of body.deletes) {
    if (typeof d !== "string" || !GALLERY_PATH.test(d)) {
      return badRequest(`Refusing to delete outside the gallery: ${String(d)}`);
    }
    deletePaths.push(d);
  }
  const binaries = inputs.filter(
    (f) => typeof f.path === "string" && !TEXT_FILE.test(f.path),
  ).length;
  if (
    message === "" ||
    inputs.length + deletePaths.length === 0 ||
    inputs.length + deletePaths.length > MAX_FILES ||
    binaries > MAX_BINARIES
  ) {
    return badRequest(
      `A message and 1–${MAX_FILES} files (at most ${MAX_BINARIES} photos or models) are required`,
    );
  }
  const files: RepoFile[] = [];
  for (const input of inputs) {
    if (
      typeof input.path !== "string" ||
      typeof input.contentBase64 !== "string"
    ) {
      return badRequest("Each file needs a path and base64 content");
    }
    if (!GALLERY_PATH.test(input.path)) {
      return badRequest(`Refusing to write outside the gallery: ${input.path}`);
    }
    if (input.contentBase64.length > 24_000_000) {
      return badRequest(`${input.path} is too large (24MB base64 cap)`);
    }
    if (
      input.contentBase64.length % 4 !== 0 ||
      !BASE64.test(input.contentBase64)
    ) {
      return badRequest(`${input.path} is not valid base64`);
    }
    if (TEXT_FILE.test(input.path)) {
      // Small text: decoded here and written inline, no upload needed.
      let bytes: Uint8Array;
      try {
        const bin = atob(input.contentBase64);
        bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      } catch {
        return badRequest(`${input.path} is not valid base64`);
      }
      files.push({ path: input.path, text: new TextDecoder().decode(bytes) });
    } else {
      // Photos and models pass through as base64: decoding megabytes would
      // spend the Worker's CPU budget for nothing.
      files.push({ path: input.path, base64: input.contentBase64 });
    }
  }
  for (const path of deletePaths) files.push({ path, deleted: true });
  const removals = deletePaths.filter((path) => /\.md$/i.test(path));
  const paintings = files.filter((f) => "text" in f && /\.md$/i.test(f.path));
  const uploads = files.filter((f) => "base64" in f);
  const settings = files.map((f) => f.path).filter(isSetting);
  if (deletePaths.some(isSetting))
    return badRequest("Save the setting instead of deleting its file.");
  const translations = files.flatMap((f) => {
    if (!("text" in f)) return [];
    const source = translationSource(f.path);
    // An editor writing the English in this commit already checks it.
    return source &&
      !files.some((other) => "text" in other && other.path === source)
      ? [{ path: f.path, source }]
      : [];
  });
  const guarded =
    translations.length > 0 ||
    settings.length > 0 ||
    paintings.length > 0 ||
    removals.length > 0;
  const changed = (path = settings[0]) =>
    json(
      {
        error: path
          ? settingConflict(path)
          : removals.length
            ? "The trash has changed. Refresh the collection and try again."
            : "The collection changed while you were saving. Your changes weren’t saved. Check the latest painting before trying again.",
      },
      { status: 409 },
    );
  try {
    // Check the exact content used for each edit at a single immutable
    // revision. A missing expectation (including an old open tab) must fail.
    // null means create only. Never rebase a stale painting over a later sale.
    const parent = guarded ? await headSha(config) : undefined;
    for (const { path, source } of translations) {
      if (
        typeof body.expected[source] !== "string" ||
        (await readTextFile(config, source, parent)) !==
          body.expected[source] ||
        (await readTextFile(config, path, parent)) !== body.expected[path]
      )
        return changed();
    }
    for (const path of settings) {
      const current = await readTextFile(config, path, parent);
      const before = path === BANNER_PATH ? (current ?? "") : current;
      if (body.expected[path] !== before) return changed(path);
    }
    const changes = [];
    for (const item of paintings) {
      if (!("text" in item)) continue;
      const { path } = item;
      const expected = body.expected[path];
      if (
        expected === undefined ||
        (await readTextFile(config, path, parent)) !== expected
      )
        return changed();
      if (unversionedReplacement(expected, item.text, uploads))
        return changed();
      const problem = scheduleError(expected, item.text);
      if (problem) return badRequest(problem);
      changes.push({ path, before: expected, after: item.text });
    }
    const duplicate = await titleConflict(
      changes,
      () => listDir(config, "src/content/paintings", parent),
      (path) => readTextFile(config, path, parent),
    );
    if (duplicate)
      return json({ error: titleConflictMessage(duplicate) }, { status: 409 });
    if (removals.length > 0) {
      const purge = body.purge;
      if (!purge || inputs.length > 0 || removals.length > 20) return changed();
      for (const path of removals) {
        const current = await readTextFile(config, path, parent);
        if (!eligibleTrash(current, purge.snapshots[path], purge.automatic))
          return changed();
      }
    }
    const sha = await commitFiles(
      config,
      message,
      files,
      parent === undefined ? { rebase: true } : { parent },
    );
    return json({ ok: true, commit: sha }, { status: 201 });
  } catch (err) {
    if (guarded && isRefRace(err)) return changed();
    return githubFailure(err, "Publishing failed — the commit did not land.", {
      env: context.env,
      request: context.request,
      ...(typeof context.waitUntil === "function"
        ? { waitUntil: context.waitUntil.bind(context) }
        : {}),
    });
  }
};

/** Admin: lists filenames in the paintings folder for slug collision
 * checks. */
export const onRequestPut: PagesFunction<AppEnv> = async (context) => {
  const denied = await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  const config = gitConfig(context.env);
  if (config === null) return badRequest("GitHub publishing is not configured");
  try {
    const files = await listDir(config, "src/content/paintings");
    // The studio warns her ahead of the key's last day.
    return json({ files, keyExpires: githubKeyExpiry() });
  } catch (err) {
    return githubFailure(err, undefined, {
      env: context.env,
      request: context.request,
      ...(typeof context.waitUntil === "function"
        ? { waitUntil: context.waitUntil.bind(context) }
        : {}),
    });
  }
};
