/** Draft and edit rooms. Both render the shared PaintingDetail layout, so the
 * editor matches the buyer page. Saving commits the .md, photo, and AR
 * models. Local dev without a token uses the practice overlay. */
import { api } from "../lib/api";
import { setTrash, todayKey } from "../lib/painting-edit";
import { $, maybe, studioMode } from "../lib/dom";
import { errorMessage } from "../lib/errors";
import { practiceDelete } from "../lib/practice";
import { reportError } from "../lib/report";
import { editorStatus as setStatus, useOverlayMode } from "./studio/common";
import { createPhotos } from "./editor/photos";
import { createSuggestions } from "./editor/suggestions";
import { createPreview } from "./editor/preview";
import { createForm, type PaintingForm } from "./editor/form";
import { createSession } from "./editor/session";
import { loadEditBaseResult, saveEdit } from "./editor/edit";
import { saveNew } from "./editor/upload";
import { wireDelete } from "./editor/delete";

let currentForm: PaintingForm | undefined;
function initStudio(): void {
  const main = document.getElementById("main");
  if (main === null) return;
  // studioMode narrows data-mode to the studio rooms, so a renamed mode
  // fails here rather than downstream.
  const mode = studioMode(main);
  if (mode === null) return;
  const key = `${mode}|${main.dataset.slug ?? ""}|${main.dataset.mdPath ?? ""}`;
  if (main.dataset.studioWired === key) return;
  main.dataset.studioWired = key;

  const suggestions = createSuggestions();
  const photos = createPhotos(main, suggestions.clearSuggestions);
  const { refreshPreview, initShare } = createPreview(photos.sharePhotoUrl);
  const form = createForm(main, refreshPreview, photos);
  const { whileBusy, beginSave, details } = createSession(main, form, photos);
  currentForm = form;
  if (mode === "draft") {
    suggestions.initSuggest(photos);
    photos.initPhotoFix(() => Promise.resolve(null));
    // Clicking the preview title or price focuses its field.
    for (const [pvId, fieldId, name] of [
      ["pv-title", "de-title", "title"],
      ["pv-price", "de-price", "price"],
    ] as const) {
      const pv = maybe(pvId);
      const field = maybe(fieldId);
      if (pv === null || field === null) continue;
      pv.tabIndex = 0;
      pv.title = `Edit the ${name} below`;
      pv.addEventListener("click", () => field.focus());
      pv.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          field.focus();
        }
      });
    }
    maybe("de-save-draft")?.addEventListener(
      "click",
      () =>
        void whileBusy("de-save-draft", "Saving…", (save) =>
          saveNew(save, "draft"),
        ),
    );
    maybe("de-publish")?.addEventListener(
      "click",
      () =>
        void whileBusy("de-publish", "Publishing…", (save) =>
          saveNew(save, "publish"),
        ),
    );
    return;
  }

  // Edit room.
  const slug = main.dataset.slug ?? "";
  const mdPath = main.dataset.mdPath ?? "";
  const draft = (main.dataset.draft ?? "") === "1";
  // Wire the buttons now while the file loads. If it fails to load outside
  // dev practice, the buttons are disabled.
  const uploadId = main.dataset.uploadId ?? "";
  const detailsBox = main.querySelector("fieldset#de-details");
  if (detailsBox instanceof HTMLFieldSetElement) detailsBox.disabled = true;
  const basePromise = loadEditBaseResult(mdPath, uploadId);
  photos.initPhotoFix(async () => {
    const res = await basePromise;
    if (!res.ok) return null;
    const image = res.parsed.image;
    return image === "" ? null : `src/content/paintings/${image}`;
  });
  void basePromise.then(async (baseRes) => {
    if (!main.isConnected) return;
    if (baseRes.ok) {
      form.refreshSavedFields(baseRes.parsed);
      void details.refresh(baseRes.parsed.detailPhotos ?? []).then((ready) => {
        if (ready && detailsBox instanceof HTMLFieldSetElement)
          detailsBox.disabled = false;
      });
      // The built image can belong to the previous save. Don't send it
      // to the writing helper while the current photo is downloading.
      const photoReady = await photos.refreshSavedPhoto(main, baseRes.parsed);
      if (!photoReady || !main.isConnected) return;
      suggestions.initSuggest(photos);
      // Keep sharing hidden until the caption and photo are both current.
      if (!baseRes.parsed.draft && !baseRes.parsed.trash) initShare();
      return;
    }
    const practice = await useOverlayMode();
    if (!main.isConnected) return;
    if (practice) {
      suggestions.initSuggest(photos);
      if (detailsBox instanceof HTMLFieldSetElement)
        detailsBox.disabled = false;
      initShare();
      return;
    }
    if (baseRes.err !== null) {
      reportError("studio.edit_load_failed", baseRes.err);
    }
    setStatus(
      baseRes.err !== null
        ? errorMessage(baseRes.err)
        : "Couldn't load this painting's file.",
      true,
    );
    // `as const` lets maybe() resolve each id to HTMLButtonElement.
    for (const id of ["de-save", "de-visibility", "de-del"] as const) {
      const b = maybe(id);
      if (b !== null) b.disabled = true;
    }
  });
  maybe("de-save")?.addEventListener(
    "click",
    () =>
      void whileBusy("de-save", "Saving…", (save) =>
        basePromise.then((baseRes) =>
          saveEdit(save, slug, mdPath, baseRes, draft, "save"),
        ),
      ),
  );
  maybe("de-visibility")?.addEventListener(
    "click",
    () =>
      void whileBusy(
        "de-visibility",
        draft ? "Publishing…" : "Unpublishing…",
        (save) =>
          basePromise.then((baseRes) =>
            saveEdit(save, slug, mdPath, baseRes, draft, "change-visibility"),
          ),
      ),
  );
  wireDelete(
    "de-del",
    () => $("de-title").value.trim(),
    async () => {
      const save = beginSave();
      if (await useOverlayMode()) {
        practiceDelete(slug);
        save.finish(
          "Deleted from this tab's practice list — the real file is untouched.",
        );
        return;
      }
      // The latest copy, so trash (and a later restore) keeps every save.
      const baseRes = await loadEditBaseResult(mdPath, uploadId);
      if (!baseRes.ok) {
        if (baseRes.err !== null) throw baseRes.err;
        throw new Error("Couldn't load this painting's file.");
      }
      const { parsed } = baseRes;
      await api.commitFiles(
        `Move to trash: ${parsed.title}`,
        [{ path: mdPath, blob: setTrash(baseRes.content, true, todayKey()) }],
        [],
        { [mdPath]: baseRes.content },
      );
      save.finish(
        `Moved "${parsed.title}" to trash — 30 days to change your mind.`,
      );
    },
  );
}

// Flush typing before a swap replaces the form or the phone suspends us.
// An idle room mustn't overwrite another tab's more recent backup.
function flushBackup(): void {
  currentForm?.flush();
}
document.addEventListener("astro:before-swap", () => {
  flushBackup();
  currentForm = undefined;
});
window.addEventListener("pagehide", flushBackup);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushBackup();
});

window.addEventListener("pageshow", (e) => {
  // A successful save changed the file, photo versions and comparison
  // baselines. Reopen it on Back. Leave unsaved rooms intact.
  if (e.persisted && currentForm?.leaving) window.location.reload();
});

initStudio();
document.addEventListener("astro:page-load", initStudio);
