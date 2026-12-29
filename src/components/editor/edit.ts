import { api } from "../../lib/api";
import { slugifyTitle } from "../../lib/site";
import {
  formatAlerts,
  parsePainting,
  todayKey,
  type PaintingEdits,
  type ParsedPainting,
} from "../../lib/painting-edit";

import { errorMessage } from "../../lib/errors";
import { practiceUpsert } from "../../lib/practice";
import { useOverlayMode } from "../studio/common";
import { readFields, validSchedule, practicePainting } from "./fields";
import {
  visibilityChange,
  checkEdit,
  requireSamePainting,
} from "../../lib/painting-save";
import type { PaintingSave } from "./session";
import {
  confirmPublish,
  announcementNote,
  draftSaved,
  renamedHistory,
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
  const photoBase = save.reconcileEdit(latest.content, latest.parsed) ?? opened;

  switch (
    checkEdit(latest.parsed, draft, save.photoReplaced ? photoBase : null)
  ) {
    case "ready":
      return latest;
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
    const change =
      action === "change-visibility"
        ? visibilityChange(base.parsed, choice.email, todayKey())
        : null;
    if (
      change?.kind === "publish" &&
      !confirmPublish(merged.title, change.announce)
    )
      return;
    if (change)
      save.status(change.kind === "publish" ? "Publishing…" : "Unpublishing…");

    const extra = save.details.changes(base.parsed.detailPhotos);
    const edits: PaintingEdits = {
      ...extra.edits,
      ...merged,
      draft: change?.draft ?? draft,
      // Only an ordinary draft save retains a schedule and email choice.
      publishOn: draft && !change ? merged.publishOn : "",
      alertOnPublish: draft && !change ? formatAlerts(choice) : "",
      ...(change?.kind === "publish" ? { dateAdded: change.dateAdded } : {}),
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
      change,
    );
    let message: string;
    if (change?.kind === "publish")
      message = `Published "${merged.title}" — live in a few minutes.${change.announce ? announcementNote : ""}`;
    else if (change?.kind === "unpublish")
      message = `Unpublished "${merged.title}" — off the site in a few minutes.`;
    else
      message = draft
        ? draftSaved(merged.title, merged.publishOn, choice)
        : `Saved "${merged.title}" — live in a few minutes.`;
    save.finish(previewNote ? `${message} ${previewNote}` : message);
  } catch (err) {
    save.status(errorMessage(err), true);
  }
}
