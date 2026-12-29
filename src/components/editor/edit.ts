import { api } from "../../lib/api";
import { slugifyTitle } from "../../lib/site";
import {
  formatAlerts,
  markPublication,
  parsePainting,
  retiredModels,
  todayKey,
  type PaintingEdits,
  type ParsedPainting,
} from "../../lib/painting-edit";

import { errorMessage } from "../../lib/errors";
import { practiceUpsert } from "../../lib/practice";
import { useOverlayMode } from "../studio/common";
import { readFields, validSchedule, practicePainting } from "./fields";
import {
  type MergedFields,
  type VisibilityChange,
  visibilityChange,
  checkEdit,
  requireSamePainting,
} from "../../lib/painting-save";
import type { PaintingSave } from "./session";
import {
  confirmPublish,
  announcementNote,
  draftSaved,
  startTranslation,
  finishTranslation,
  renamedHistory,
  buildEditedFiles,
  commitEdits,
} from "./commit";

type EditBaseResult =
  | { ok: true; content: string; parsed: ParsedPainting }
  | { ok: false; err: unknown };

/** Base file for the edit room: repo content, or error details when
 * unavailable. */
export async function loadEditBaseResult(
  mdPath: string,
  uploadId: string,
): Promise<EditBaseResult> {
  try {
    const content = await api.getPaintingFile(mdPath);
    if (content === null) return { ok: false, err: null };
    const parsed = requireSamePainting(parsePainting(content), uploadId);
    return { ok: true, content, parsed };
  } catch (err: unknown) {
    return { ok: false, err };
  }
}

type SavedPainting = { content: string; parsed: ParsedPainting };

async function latestForEdit(
  save: PaintingSave,
  mdPath: string,
  draft: boolean,
  opened: ParsedPainting,
): Promise<SavedPainting | null> {
  // The latest copy in git, not the one from when the room opened: a sale
  // or another save may have landed since.
  const latest = await loadEditBaseResult(mdPath, opened.uploadId);
  if (!save.active) return null;
  if (!latest.ok) {
    if (latest.err !== null) throw latest.err;
    throw new Error("Couldn't load the latest copy of this painting");
  }
  const base = { content: latest.content, parsed: latest.parsed };
  const photoBase = save.reconcileEdit(base.content, base.parsed) ?? opened;

  switch (
    checkEdit(base.parsed, draft, save.photoReplaced ? photoBase : null)
  ) {
    case "ready":
      return base;
    case "trash":
      throw new Error("This painting is in Trash. Restore it before editing.");

    case "photo":
      throw new Error(
        "The saved photo has changed. Your changes weren’t saved. Reopen the painting to check the new photo before editing it.",
      );

    case "visibility":
      throw new Error(
        "This painting's publishing status changed. Reload it before saving.",
      );
  }
}

/** Every action starts with the room's original visibility and verifies it
 * against the latest file before asking about overwrites or publication. */
export async function saveEdit(
  save: PaintingSave,
  slug: string,
  mdPath: string,
  baseRes: EditBaseResult,
  draft: boolean,
  action: "save" | "change-visibility",
): Promise<void> {
  const practice = await useOverlayMode();
  if (!save.active) return;
  const fields = readFields();
  if (!fields) return;
  if (practice) {
    if (action === "save") {
      if (draft && !validSchedule(fields.publishOn)) return;
      practiceUpsert(practicePainting(slug, fields, draft));
      save.finish(
        `Saved "${fields.title}" in this tab's practice list — publish it on the live site.`,
      );
    } else {
      if (draft && !confirmPublish(fields.title, save.form.alertChoice().email))
        return;
      practiceUpsert({
        ...practicePainting(slug, fields, !draft),
        publishOn: "",
      });
      save.finish(
        `${draft ? "Published" : "Unpublished"} "${fields.title}" in this tab's practice list.`,
      );
    }
    return;
  }
  if (!baseRes.ok) {
    save.status(
      baseRes.err !== null
        ? errorMessage(baseRes.err)
        : "Couldn't load this painting's file.",
      true,
    );
    return;
  }
  if (action === "save")
    save.status(draft ? "Saving draft…" : "Saving… (live in a few minutes)");
  try {
    const base = await latestForEdit(save, mdPath, draft, baseRes.parsed);
    if (!base) return;
    if (
      action === "change-visibility" &&
      (save.photoReplaced || save.details.modified())
    ) {
      save.status(
        "Save the photo changes first, then publish or unpublish.",
        true,
      );
      return;
    }
    const choice = save.form.alertChoice(base.parsed.alertOnPublish);
    const merged = save.form.mergedFields(base.parsed, fields);
    if (action === "save" && draft && !validSchedule(merged.publishOn)) return;
    if (!save.form.confirmOverwrites(base.parsed, merged)) {
      save.status("Nothing was saved this time. Your edits are still here.");
      return;
    }
    if (action === "change-visibility") {
      const change = visibilityChange(base.parsed, choice.email, todayKey());
      if (
        change.kind === "publish" &&
        !confirmPublish(merged.title, change.announce)
      )
        return;
      save.status(change.kind === "publish" ? "Publishing…" : "Unpublishing…");
      const previewNote = await commitVisibility(
        save,
        mdPath,
        base,
        slug,
        merged,
        change,
      );
      const alerts = change.announce ? announcementNote : "";
      const message =
        change.kind === "publish"
          ? `Published "${merged.title}" — live in a few minutes.${alerts}`
          : `Unpublished "${merged.title}" — off the site in a few minutes.`;
      save.finish(previewNote === null ? message : `${message} ${previewNote}`);
      return;
    }
    const extra = save.details.changes(base.parsed.detailPhotos);
    const edits: PaintingEdits = {
      ...extra.edits,
      ...merged,
      draft,
      // Untouched email choices come from the latest version too.
      alertOnPublish: draft ? formatAlerts(choice) : "",
      slugHistory: renamedHistory(
        base.parsed,
        slugifyTitle(base.parsed.title) || slug,
        merged.title,
      ),
    };
    const previewNote = await commitEdits(
      save,
      mdPath,
      base,
      edits,
      extra,
      save.photoReplaced,
    );
    const saved = draft
      ? draftSaved(merged.title, merged.publishOn, choice)
      : `Saved "${merged.title}" — live in a few minutes.`;
    save.finish(previewNote === null ? saved : `${saved} ${previewNote}`);
  } catch (err) {
    save.status(errorMessage(err), true);
  }
}

/** Commit the same merged fields that the artist just confirmed. */
async function commitVisibility(
  save: PaintingSave,
  mdPath: string,
  base: SavedPainting,
  oldSlug: string,
  merged: MergedFields,
  change: VisibilityChange,
): Promise<string | null> {
  const translating = startTranslation(mdPath, merged);
  const edits: PaintingEdits = {
    ...merged,
    draft: change.draft,
    // Both actions end the old schedule. Unpublish must stay private.
    publishOn: "",
    alertOnPublish: "",
    // Publishing a draft dates it today, as a scheduled publish does, so
    // the homepage features it as her newest.
    ...(change.kind === "publish" ? { dateAdded: change.dateAdded } : {}),
    slugHistory: renamedHistory(
      base.parsed,
      slugifyTitle(base.parsed.title) || oldSlug,
      merged.title,
    ),
  };
  const rebuilt = await buildEditedFiles(save, mdPath, base, edits);
  const files = rebuilt.files.map((f) =>
    f.path === mdPath && typeof f.blob === "string"
      ? { ...f, blob: markPublication(f.blob, change.announce) }
      : f,
  );
  const translation = await finishTranslation(save, translating);
  if (translation !== null) files.push(translation);
  const md = files.find((file) => file.path === mdPath)?.blob;
  if (typeof md !== "string") throw new Error("Missing painting details.");
  await api.commitFiles(
    `Edit painting: ${merged.title}`,
    files,
    retiredModels(mdPath, base.parsed, md),
    {
      [mdPath]: base.content,
    },
  );
  return rebuilt.note;
}
