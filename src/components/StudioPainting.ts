/** Draft and edit rooms. Both render the shared PaintingDetail layout, so the
 * editor matches the buyer page. Saving commits the .md, photo, and AR
 * models. Local dev without a token uses the practice overlay. */
import { api } from "../lib/api";
import { $, maybe, studioMode } from "../lib/dom";
import { errorMessage } from "../lib/errors";
import { loadPracticeOverlay, practiceDelete } from "../lib/practice";
import { isPublishDue, todayKey } from "../lib/painting-edit";
import { reportError } from "../lib/report";
import { editorStatus as setStatus, useOverlayMode } from "./studio/common";
import { createPhotos } from "./editor/photos";
import { initSavedAr } from "./editor/wall-preview";
import { createSuggestions } from "./editor/suggestions";
import { createPreview } from "./editor/preview";
import { createForm, type PaintingForm } from "./editor/form";
import { createSession, type PaintingSave } from "./editor/session";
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
  const { refreshPreview, initShare, clearShareStatus } = createPreview();
  const photos = createPhotos(
    main,
    suggestions.clearSuggestions,
    clearShareStatus,
  );
  const form = createForm(main, refreshPreview, photos);
  const { whileBusy, details } = createSession(main, form, photos);
  currentForm = form;
  // Wait for the local snapshot before enabling changes to the photo
  // list. Text stays editable while the saved painting is checked.
  const photoControls = form.hasSavedPhotos
    ? main.querySelectorAll<HTMLElement>(
        "#de-photo, #de-replace, #de-fix, #de-details, #de-separate, #de-save-draft, #de-publish",
      )
    : [];
  for (const control of photoControls) control.inert = true;
  async function recoverPhotos() {
    await form.restorePhotos();
    for (const control of photoControls) control.inert = false;
  }
  if (mode === "draft") {
    if (form.hasSavedPhotos) void recoverPhotos();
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
  let draft = main.dataset.draft === "1";
  // A save must never start with a missing baseline. Keep typing available
  // while the file loads, and let a failed read retry without losing edits.
  const uploadId = main.dataset.uploadId ?? "";
  const detailsBox = main.querySelector("fieldset#de-details");
  if (detailsBox instanceof HTMLFieldSetElement) detailsBox.disabled = true;
  const saveButton = $("de-save");
  const visibility = $("de-visibility");
  const deleteButton = $("de-del");
  const saveLabel = saveButton.textContent;
  saveButton.disabled = visibility.disabled = true;
  deleteButton.disabled = true;
  let retryLoad = false;
  let basePromise = loadEditBaseResult(mdPath, uploadId);
  photos.initPhotoFix(async () => {
    const res = await basePromise;
    if (!res.ok) return null;
    const image = res.parsed.image;
    return image === "" ? null : `src/content/paintings/${image}`;
  });
  const loadStatus = $("de-load-status");
  // The legend's retry stays available while the fieldset is disabled.
  const retryPhotos = $("de-retry-photos");
  function offerRetry(message: string) {
    loadStatus.textContent = message;
    retryLoad = true;
    saveButton.textContent = "Retry loading";
    saveButton.disabled = false;
  }
  const loadRoom = async () => {
    loadStatus.textContent = "Checking the saved painting…";
    const baseRes = await basePromise;
    if (!main.isConnected) return;
    if (baseRes.ok) {
      const loadDetails = async () => {
        retryPhotos.hidden = true;
        const ready = await details.refresh(baseRes.parsed.detailPhotos ?? []);
        if (!main.isConnected) return false;
        if (ready && detailsBox instanceof HTMLFieldSetElement)
          detailsBox.disabled = false;
        else if (!ready && !form.hasSavedPhotos) retryPhotos.hidden = false;
        return ready;
      };
      const refreshed = loadDetails();
      // Restoring against an incomplete list would discard her unfinished
      // close-ups. Keep their backup intact until the saved list is ready.
      // A room without a backup can still save text during a photo outage.
      if (form.hasSavedPhotos) {
        const ready = await refreshed;
        if (!main.isConnected) return;
        if (!ready) {
          offerRetry(
            "Retry loading to recover your extra photos before saving.",
          );
          return;
        }
      }
      initSavedAr(main, baseRes.parsed);
      form.refreshSavedFields(baseRes.parsed);
      if (form.hasSavedPhotos) await recoverPhotos();
      if (!main.isConnected) return;
      retryPhotos.addEventListener("click", () => {
        if (!retryPhotos.hidden) void loadDetails();
      });
      loadStatus.textContent = "";
      saveButton.disabled = visibility.disabled = false;
      if (!baseRes.parsed.trash && baseRes.parsed.draft === draft) {
        deleteButton.disabled = false;
        wireDelete("de-del", baseRes.parsed.title, () =>
          whileBusy("de-del", "Moving…", async (save) => {
            if (await useOverlayMode()) return practiceTrash(save);
            await api.moveToTrash(mdPath, baseRes.content);
            save.finish(
              `Moved "${baseRes.parsed.title}" to trash — 30 days to change your mind.`,
            );
          }),
        );
      }
      // The built image can belong to the previous save. Don't send it
      // to the writing helper while the current photo is downloading.
      const photoReady = await photos.refreshSavedPhoto(main, baseRes.parsed);
      if (!photoReady || !main.isConnected) return;
      suggestions.initSuggest(photos);
      // Keep sharing hidden until the caption and photo are both current.
      if (!baseRes.parsed.draft && !baseRes.parsed.trash)
        initShare(photos.sharePhotoUrl);
      return;
    }
    const practice = await useOverlayMode();
    if (!main.isConnected) return;
    if (practice) {
      // Match the dashboard's local copy. Refresh saved defaults like a
      // real file read so typing and restored edits still take precedence.
      const saved = loadPracticeOverlay().upserts[slug];
      if (saved?.slug === slug) {
        draft = saved.draft && !isPublishDue(saved.publishOn, todayKey());
        form.refreshSavedFields({
          ...saved,
          price: String(saved.price),
          publishOn: draft ? saved.publishOn : "",
        });
        visibility.textContent = draft ? "Publish" : "Unpublish";
      }
      if (form.hasSavedPhotos) await recoverPhotos();
      if (!main.isConnected) return;
      initSavedAr(main, "practice");
      loadStatus.textContent = "";
      saveButton.disabled = visibility.disabled = deleteButton.disabled = false;
      wireDelete("de-del", saved?.title ?? main.dataset.title ?? "", () =>
        whileBusy("de-del", "Moving…", practiceTrash),
      );
      suggestions.initSuggest(photos);
      if (detailsBox instanceof HTMLFieldSetElement)
        detailsBox.disabled = false;
      if (!draft) initShare(photos.sharePhotoUrl);
      return;
    }
    if (baseRes.err !== null) {
      reportError("studio.edit_load_failed", baseRes.err);
    }
    setStatus(
      baseRes.err instanceof DOMException && baseRes.err.name === "TimeoutError"
        ? "The saved painting took too long to load. Please try again."
        : baseRes.err !== null
          ? errorMessage(baseRes.err)
          : "Couldn't load this painting's file.",
      true,
    );
    offerRetry(
      "Couldn’t check the saved painting. Retry loading to save your changes.",
    );
  };
  void loadRoom();
  saveButton.addEventListener("click", () => {
    if (retryLoad) {
      retryLoad = false;
      saveButton.disabled = true;
      saveButton.textContent = saveLabel;
      setStatus("");
      basePromise = loadEditBaseResult(mdPath, uploadId);
      void loadRoom();
      return;
    }
    void whileBusy("de-save", "Saving…", (save) =>
      basePromise.then((baseRes) =>
        saveEdit(save, slug, mdPath, baseRes, draft, "save"),
      ),
    );
  });
  visibility.addEventListener(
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
  async function practiceTrash(save: PaintingSave) {
    practiceDelete(slug);
    save.finish(
      "Deleted from this tab's practice list — the real file is untouched.",
    );
  }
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
