import { api, existingTitles, LIST_FAILED, uniqueSlug } from "../../lib/api";
import { formatPriceCAD } from "../../lib/money";
import { titleConflictMessage } from "../../lib/painting-titles";
import { isTitleTaken, slugifyTitle } from "../../lib/site";
import {
  buildMarkdown,
  formatAlerts,
  markPublication,
  patchPainting,
  type PaintingEdits,
} from "../../lib/painting-edit";
import type { PendingUpload } from "../../lib/autosave";
import { errorMessage } from "../../lib/errors";
import { practiceUpsert } from "../../lib/practice";
import { reportError } from "../../lib/report";
import { useOverlayMode } from "../studio/common";
import { readFields, validSchedule, practicePainting } from "./fields";
import { type FieldSet, inspectUpload } from "../../lib/painting-save";
import type { PaintingSave } from "./session";
import {
  confirmPublish,
  announcementNote,
  draftSaved,
  startTranslation,
  finishTranslation,
  renamedHistory,
  retryPreview,
  commitEdits,
} from "./commit";

/** For an upload, check the title before preparing the photo and choose
 * the destination from that listing. The server checks creates and renames
 * again at the exact commit parent. An ordinary edit needs no directory read. */
async function checkedFiles(
  save: PaintingSave,
  title: string,
): Promise<string[] | null> {
  try {
    const { titles, files } = await existingTitles();
    if (isTitleTaken(titles, title, null)) {
      save.status(titleConflictMessage(title), true);
      return null;
    }
    return files;
  } catch (err) {
    if (await useOverlayMode()) return [];
    reportError("studio.list_failed", err);
    save.status(LIST_FAILED, true);
    return null;
  }
}

/** Retry the same destination even after a rename. Never create a second
 * listing or announce the same painting again to apply a correction. */
async function recoverUpload(
  save: PaintingSave,
  upload: PendingUpload,
  fields: FieldSet,
  draft: boolean,
): Promise<boolean> {
  const mdPath = `src/content/paintings/${upload.slug}.md`;

  const result = inspectUpload(
    upload,
    await api.getPaintingFile(mdPath),
    draft,
  );
  if (!save.active) return true;
  switch (result.kind) {
    case "missing":
      if (
        save.form.retry?.restored &&
        save.details.count < result.detailCount
      ) {
        if (!save.photos.preparedBlob) {
          throw new Error(
            "Choose the main photo and your extra photos again. The earlier upload didn’t go through.",
          );
        }
        const before =
          result.detailCount === 1
            ? "1 extra photo"
            : `${result.detailCount} extra photos`;
        if (
          !window.confirm(
            `Your earlier upload had ${before}. Only ${save.details.count} selected now. Continue with fewer photos? Cancel to choose them again.`,
          )
        )
          return true;
      }
      return false;
    case "occupied":
      save.form.reset();
      throw new Error(
        "Another painting already uses that file. Check the collection before trying again.",
      );
    case "changed":
      throw new Error(
        "Your earlier save went through, but the painting has changed since then. Check the collection. Your edits are still here.",
      );
    case "different-visibility":
      throw new Error(
        result.draft
          ? "Your draft was saved. Choose Save draft to keep these changes, then publish from the collection."
          : "This painting was already published. Choose Publish to update it, or unpublish it from the collection.",
      );
    case "recover":
      break;
  }
  const { content, parsed: existing } = result;
  const choice = save.form.alertChoice();
  const sentPhoto = save.form.retry?.photo ?? null;
  if (result.missingPhoto && save.photos.preparedBlob === null)
    throw new Error(
      "The replacement photo wasn't saved. Choose the photo again before saving.",
    );
  const replacePhoto =
    save.photos.preparedBlob !== null &&
    (result.missingPhoto || sentPhoto !== save.photos.photoGen);
  const restored = save.form.retry?.restored ?? true;
  if (restored && result.missingDetails && !save.details.modified())
    throw new Error(
      "The changes to your extra photos weren’t saved. Choose the photos again or open the saved painting from your collection to edit them.",
    );
  const extra = save.details.forRetry(existing.detailPhotos ?? [], !restored);
  const edits: PaintingEdits = {
    ...extra.edits,
    title: fields.title,
    price: fields.price.toFixed(2),
    sold: fields.sold,
    description: fields.description,
    alt: fields.alt,
    medium: fields.medium,
    widthIn: String(fields.widthIn ?? ""),
    heightIn: String(fields.heightIn ?? ""),
    depthIn: String(fields.depthIn ?? ""),
    publishOn: draft ? fields.publishOn : "",
    alertOnPublish: draft ? formatAlerts(choice) : "",
    draft,
    slugHistory: renamedHistory(
      existing,
      slugifyTitle(existing.title),
      fields.title,
    ),
  };
  if (!replacePhoto && patchPainting(content, edits) === content) {
    save.finish(`Your earlier save of "${existing.title}" went through.`);
    return true;
  }
  if (draft && !validSchedule(fields.publishOn)) return true;
  if (
    !window.confirm(
      `"${existing.title}" was already ${draft ? "saved as a draft" : "published"}. Save your latest changes to that painting?${draft ? "" : " This won't send another email."} Cancel keeps your edits here.`,
    )
  )
    return true;
  const note = await commitEdits(
    save,
    mdPath,
    { content, parsed: existing },
    edits,
    extra,
    replacePhoto,
    upload,
  );
  const message = draft
    ? draftSaved(fields.title, fields.publishOn, choice)
    : `Updated "${fields.title}" — live in a few minutes.`;
  save.finish(note ? `${message} ${note}` : message);
  return true;
}

/** Commits a new painting, as a draft or published, and returns to /admin. */
export async function saveNew(
  save: PaintingSave,
  action: "draft" | "publish",
): Promise<void> {
  const draft = action === "draft";
  const fields = readFields();
  if (fields === null) return;

  const retry = save.form.retry?.upload;
  if (retry) {
    try {
      if (await recoverUpload(save, retry, fields, draft)) return;
    } catch (err) {
      save.status(errorMessage(err), true);
      return;
    }
  }
  if (draft && !validSchedule(fields.publishOn)) return;
  if (save.photos.preparedBlob === null) {
    save.status("Choose a photo first.", true);
    return;
  }
  const photo = save.photos.preparedBlob;
  const listing = await checkedFiles(save, fields.title);
  if (!save.active || listing === null) return;
  const choice = save.form.alertChoice();
  if (!draft && !confirmPublish(fields.title, choice.email)) return;
  const practiceMode = await useOverlayMode();
  if (!save.active) return;
  if (practiceMode) {
    const slug = slugifyTitle(fields.title);
    practiceUpsert(
      practicePainting(
        slug,
        { ...fields, price: Math.round(fields.price * 100) / 100 },
        draft,
      ),
    );
    save.finish(
      draft
        ? `Draft "${fields.title}" kept in this tab's practice list — publish it on the live site.`
        : `Practice save of "${fields.title}" kept in this tab — publish it on the live site.`,
    );
    return;
  }
  save.status(
    draft
      ? "Saving draft…"
      : "Publishing… (photo, page, and preview in one commit)",
  );
  try {
    const extra = save.details.changes();
    const upload = retry ?? {
      slug: uniqueSlug(fields.title, listing),
      id: crypto.randomUUID(),
    };
    const slug = upload.slug;
    const translating = startTranslation(
      `src/content/paintings/${slug}.md`,
      fields,
    );
    const imageFile = `${slug}.jpg`;
    const models = await save.photos.modelBlobs(save, fields);
    const content = markPublication(
      buildMarkdown({
        ...extra.edits,
        uploadId: upload.id,
        title: fields.title,
        price: fields.price,
        sold: fields.sold,
        alt: fields.alt,
        description: fields.description,
        imageFile,
        widthIn: fields.widthIn,
        heightIn: fields.heightIn,
        depthIn: fields.depthIn,
        medium: fields.medium,
        draft,
        // Publishing goes live now. A date only applies to drafts, as
        // the scheduled publish date.
        publishOn: draft ? fields.publishOn : "",
        // This is a preference until the painting is published.
        alertOnPublish: draft ? formatAlerts(choice) : "",
        modelGlb: models === null ? "" : `/models/${slug}.glb`,
        modelUsdz: models === null ? "" : `/models/${slug}.usdz`,
      }),
      !draft && choice.email,
    );
    const files: Array<{ path: string; blob: Blob | string }> = [
      { path: `src/content/paintings/${slug}.md`, blob: content },
      { path: `src/content/paintings/${imageFile}`, blob: photo },
      ...extra.files,
    ];
    if (models !== null) {
      files.push(
        { path: `public/models/${slug}.glb`, blob: models.glb },
        { path: `public/models/${slug}.usdz`, blob: models.usdz },
      );
    }
    const translation = await finishTranslation(save, translating);
    if (translation !== null) files.push(translation);
    const sent = { slug, id: upload.id, content };
    save.remember(sent);
    try {
      await api.commitFiles(
        draft ? `Save draft: ${fields.title}` : `Add painting: ${fields.title}`,
        files,
        [],
        { [`src/content/paintings/${slug}.md`]: null },
      );
    } catch (err) {
      if (!save.active) return;
      if (await recoverUpload(save, sent, fields, draft)) return;
      throw err;
    }
    const priceCents = Math.round(fields.price * 100);
    const alerts = !draft && choice.email ? announcementNote : "";
    const noPreview =
      models === null && fields.widthIn !== null && fields.heightIn !== null
        ? ` ${retryPreview}`
        : "";
    save.finish(
      (draft
        ? draftSaved(fields.title, fields.publishOn, choice)
        : `Published "${fields.title}" (${formatPriceCAD(priceCents)}) — live in a few minutes.${alerts}`) +
        noPreview,
    );
  } catch (err) {
    save.status(errorMessage(err), true);
  }
}
