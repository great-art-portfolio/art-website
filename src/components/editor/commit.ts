import { api } from "../../lib/api";
import { slugifyTitle } from "../../lib/site";
import {
  appendSlugHistory,
  markPublication,
  measurement,
  modelUpdate,
  patchPainting,
  retiredModels,
  type AlertChoice,
  type PaintingEdits,
  type ParsedPainting,
  DEFAULT_DESCRIPTION,
} from "../../lib/painting-edit";
import { loadArTooling } from "../../lib/vendor-loader";
import type { PendingUpload } from "../../lib/autosave";
import type { VisibilityChange } from "../../lib/painting-save";
import {
  languagesLabel,
  SITE_LANGUAGES,
  translationFor,
} from "../../lib/translations";
import { reportError } from "../../lib/report";
import type { PaintingSave } from "./session";

/** Confirm the actual mailing choice, including one saved with a draft. */
export function confirmPublish(title: string, email: boolean): boolean {
  return window.confirm(
    `Publish "${title}" now? It goes live on the site in a few minutes.${email ? announcementNote : ""}`,
  );
}

/** A painting file's stem ("src/content/paintings/x.md" → "x"). Kept here:
 * lib/ar has one too, but importing it would pull three.js into the page. */
const stemOf = (mdPath: string): string =>
  mdPath.replace(/^.*\//, "").replace(/\.md$/, "");

export const announcementNote =
  " Your list will be emailed once the painting is live.";

/** Keep the draft's privacy and future email choice clear after saving. */
export function draftSaved(
  title: string,
  date: string,
  choice: AlertChoice,
): string {
  const when = date
    ? `goes live ${date}`
    : "stays private until you publish it";
  return `Draft "${title}" saved — ${when}.${choice.email ? announcementNote : ""}`;
}

/** Starts translating her words for the other-language pages while the
 * save gets ready. Never fails: no translation just means the dashboard
 * catches up later. */
export async function startTranslation(
  path: string,
  fields: { title: string; description: string; alt: string; medium: string },
): Promise<{ path: string; blob: string } | null> {
  try {
    return await translationFor("painting", path, {
      title: fields.title,
      // The words the saved file will hold, so the hash matches the build's.
      description:
        fields.description.trim() === ""
          ? DEFAULT_DESCRIPTION
          : fields.description.trim(),
      alt: fields.alt,
      medium: fields.medium,
    });
  } catch {
    // The dashboard retries missing translations after the save.
    return null;
  }
}

/** Waits for the translation, saying so while it's still going. */
export async function finishTranslation(
  save: PaintingSave,
  translating: Promise<{ path: string; blob: string } | null>,
): Promise<{ path: string; blob: string } | null> {
  let done = false;
  void translating.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 0));
  if (!done)
    save.status(
      `Translating ${languagesLabel(SITE_LANGUAGES.length)} for buyers abroad…`,
    );
  return await translating;
}

/** On rename, adds the old slug to slugHistory so old links still work. */
export function renamedHistory(
  base: ParsedPainting,
  oldSlug: string,
  title: string,
): string | undefined {
  const next = slugifyTitle(title);
  if (next === "" || next === oldSlug) return undefined;
  return appendSlugHistory(base.slugHistory, oldSlug);
}

export const retryPreview =
  "The wall preview is hidden. Open the painting and save again to retry.";

/** A resize must never expose the last model at its old size. Save the
 * measurements even if the photo, tools or exporter are unavailable. */
async function buildEditedFiles(
  save: PaintingSave,
  mdPath: string,
  base: { content: string; parsed: ParsedPainting },
  edits: PaintingEdits,
) {
  const action = modelUpdate(base.parsed, edits);
  // Keep both references absent unless this size already has matching
  // models or we successfully generate a new pair below.
  let fields =
    action === "keep" ? edits : { ...edits, modelGlb: "", modelUsdz: "" };
  let models: Array<{ path: string; blob: Blob }> = [];
  let note: string | null = null;
  if (action === "rebuild") {
    try {
      const tools = await loadArTooling();
      const result = await tools.rebuildForDimFix(
        api.getPhoto,
        mdPath,
        base.parsed,
        edits,
        () =>
          save.status("Rebuilding wall preview… (true size, about 5 seconds)"),
      );
      if (result.note !== null) throw new Error(result.note);
      fields = result.edits;
      models = result.files;
    } catch (err) {
      // Loading the tools can fail before the model builder even starts.
      reportError("studio.model_rebuild", err, { mdPath });
      note = retryPreview;
    }
  }
  return { content: patchPainting(base.content, fields), models, note };
}

/** An upload found after a lost response is an edit too. Use the same
 * photo, translation, model and exact-file checks in both rooms. */
export async function commitEdits(
  save: PaintingSave,
  mdPath: string,
  base: { content: string; parsed: ParsedPainting },
  edits: PaintingEdits,
  extra: ReturnType<typeof save.details.changes>,
  replacePhoto: boolean,
  action: VisibilityChange | { kind: "retry"; upload: PendingUpload } | null,
): Promise<string | null> {
  let content: string;
  let previewNote: string | null = null;
  const translating = startTranslation(mdPath, edits);
  const files: Array<{ path: string; blob: Blob | string }> = [];
  if (replacePhoto && save.photos.preparedBlob !== null) {
    // New photo: build its models and commit everything together.
    const photo = save.photos.preparedBlob;
    const models = await save.photos.modelBlobs(save, {
      widthIn: measurement(edits.widthIn),
      heightIn: measurement(edits.heightIn),
      depthIn: measurement(edits.depthIn),
    });
    // Named after the painting's file, which never changes, not its
    // title: after a rename, a new painting with the old title would
    // otherwise overwrite these.
    const stem = stemOf(mdPath);
    const glbRef =
      base.parsed.modelGlb !== ""
        ? base.parsed.modelGlb
        : `/models/${stem}.glb`;
    const usdzRef =
      base.parsed.modelUsdz !== ""
        ? base.parsed.modelUsdz
        : `/models/${stem}.usdz`;
    content = patchPainting(base.content, {
      ...edits,
      photoVersion: crypto.randomUUID(),
      modelGlb: models === null ? "" : glbRef,
      modelUsdz: models === null ? "" : usdzRef,
    });
    const imageFile = base.parsed.image || `${stem}.jpg`;
    files.push({ path: `src/content/paintings/${imageFile}`, blob: photo });
    if (models === null && edits.widthIn && edits.heightIn)
      previewNote = retryPreview;
    if (models !== null) {
      const modelPath = (ref: string): string =>
        "public/models/" + ref.replace(/^\/models\//, "");
      files.push(
        { path: modelPath(glbRef), blob: models.glb },
        { path: modelPath(usdzRef), blob: models.usdz },
      );
    }
  } else {
    const rebuilt = await buildEditedFiles(save, mdPath, base, edits);
    content = rebuilt.content;
    files.push(...rebuilt.models);
    previewNote = rebuilt.note;
  }
  const translation = await finishTranslation(save, translating);
  if (translation !== null) files.push(translation);
  // Only a visibility change consumes the old announcement or requests a
  // new one. Ordinary edits and upload corrections keep the original ID.
  if (action && action.kind !== "retry")
    content = markPublication(content, action.announce);

  await api.commitFiles(
    `Edit painting: ${edits.title}`,
    [{ path: mdPath, blob: content }, ...files, ...extra.files],
    [...extra.deletes, ...retiredModels(mdPath, base.parsed, content)],
    { [mdPath]: base.content },
    () => {
      if (action?.kind === "retry")
        save.remember({ ...action.upload, content, before: base.content });
      else
        save.rememberEdit(
          base.content,
          content,
          extra.edits.detailPhotos,
          replacePhoto,
        );
    },
  );
  return previewNote;
}
