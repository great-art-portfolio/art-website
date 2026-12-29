import { replacePhotos } from "./photo-backup";
import { type PendingUpload, removeSavedBackup } from "../../lib/autosave";
import { maybeButton } from "../../lib/dom";
import { PracticeStorageError } from "../../lib/practice";
import type { ParsedPainting } from "../../lib/painting-edit";
import { editorStatus as setStatus } from "../studio/common";
import type { Photos } from "./photos";
import type { PaintingForm } from "./form";

function buzz(): void {
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(10);
  } catch {
    // ignore
  }
}

export function createSession(
  main: HTMLElement,
  form: PaintingForm,
  photos: Photos,
) {
  const { details } = form;
  const separate = maybeButton("de-separate");
  if (separate) {
    separate.hidden = !form.retry;
    separate.addEventListener("click", () => {
      if (!form.retry || separate.disabled) return;
      if (
        !window.confirm(
          "Keep the details and photos here for a separate painting? Your earlier upload may already be in the collection. It will stay untouched.",
        )
      )
        return;
      form.reset();
      details.separateUpload();
      form.saveBackup();
      separate.hidden = true;
      setStatus(
        "Ready for a separate painting. Check the details and photo before saving.",
      );
    });
  }
  let pendingEdit:
    | {
        before: string;
        content: string;
        acceptFields: () => void;
        detailPhotos: string[] | undefined;
        photo: number | undefined;
      }
    | undefined;
  let savedPhoto: { generation: number; painting: ParsedPainting } | undefined;
  /** Shows a tap answered at once: the button reads "Saving…" with a slim
   * moving bar and ignores more taps until the work ends. */
  async function whileBusy(
    id: "de-save" | "de-save-draft" | "de-publish" | "de-visibility" | "de-del",
    label: string,
    run: (save: PaintingSave) => Promise<void>,
  ): Promise<void> {
    const btn = maybeButton(id);
    if (btn === null || document.querySelector(".studio-toolbar [data-busy]"))
      return;
    if (details.preparing()) {
      setStatus("Wait for the extra photos to finish, then try again.", true);
      return;
    }
    const save = beginSave();
    // Don't accept edits that the in-flight commit cannot include. Leave
    // the busy button focusable and restore only previously enabled fields.
    // The close-ups may finish loading and render new controls during
    // this save. Their own loading lock is independent of this one.
    const detailsBox = main.querySelector("#de-details");
    detailsBox?.setAttribute("inert", "");
    const controls = document.querySelectorAll(
      "#main :is(input,textarea,button,select):enabled",
    );
    for (const control of controls)
      if (control !== btn || id === "de-del")
        control.setAttribute("disabled", "");
    const idle = btn.textContent ?? "";
    btn.dataset.busy = "";
    btn.setAttribute("aria-busy", "true");
    btn.textContent = label;
    try {
      // Trash acts on the saved file, even if a replacement failed to load.
      if ((id === "de-del" || (await photos.photoSettled())) && btn.isConnected)
        await run(save);
    } catch (err) {
      if (!(err instanceof PracticeStorageError)) throw err;
      save.status(err.message, true);
    } finally {
      // A successful save in a second tab may have cleared this room's
      // backup while we waited for the response.
      if (!form.leaving && btn.isConnected) {
        form.saveBackup();
        if (separate) separate.hidden = !form.retry;
      }
      if (!form.leaving || !btn.isConnected) {
        detailsBox?.removeAttribute("inert");
        for (const control of controls) control.removeAttribute("disabled");
        delete btn.dataset.busy;
        btn.removeAttribute("aria-busy");
        btn.textContent = idle;
      }
    }
  }

  /** A response can arrive after an Astro swap, even after reopening the
   * same painting. Only discard the exact snapshot that was submitted. */
  function beginSave() {
    let backup = form.saveBackup();
    return {
      form,
      photos,
      details,
      get active() {
        return main.isConnected;
      },
      // The commit is atomic. Only an exact match on the next read can
      // acknowledge our edits without bypassing another editor's changes.
      rememberEdit(
        before: string,
        content: string,
        detailPhotos: string[] | undefined,
        replaced: boolean,
      ) {
        if (!main.isConnected)
          throw new DOMException("The painting room closed.", "AbortError");
        pendingEdit = {
          before,
          content,
          acceptFields: form.captureEdit(),
          detailPhotos,
          photo: replaced ? photos.photoGen : undefined,
        };
        // Keep the submitted fields even if the tab closes during the write.
        backup = form.saveBackup();
      },
      reconcileEdit(content: string, parsed: ParsedPainting) {
        if (pendingEdit?.content === content) {
          pendingEdit.acceptFields();
          if (pendingEdit.detailPhotos)
            details.acceptSaved(pendingEdit.detailPhotos);
          if (pendingEdit.photo !== undefined)
            savedPhoto = { generation: pendingEdit.photo, painting: parsed };
          pendingEdit = undefined;
        } else if (
          pendingEdit &&
          pendingEdit.before !== content &&
          (form.revertedEdit ||
            (pendingEdit.detailPhotos && !details.modified()))
        ) {
          // A third version landed. A reversal looks untouched against the
          // original defaults, so a normal merge would silently discard it.
          throw new Error(
            "The painting changed again after the last save. Reopen it to check the saved details before trying again.",
          );
        }
        return savedPhoto?.painting;
      },
      get photoReplaced() {
        return (
          photos.preparedBlob !== null &&
          photos.photoGen !== savedPhoto?.generation
        );
      },
      remember(upload: PendingUpload) {
        // A retry that stops before the commit must leave its backup intact.
        if (!main.isConnected)
          throw new DOMException("The painting room closed.", "AbortError");

        backup = form.remember(upload);
      },
      status(message: string, error = false) {
        if (main.isConnected) setStatus(message, error);
      },
      finish(flash: string) {
        if (backup) {
          if (backup.media)
            void replacePhotos(backup.media).catch(() => {
              // Storage can be unavailable. Abandoned snapshots also expire.
            });
          for (const store of ["sessionStorage", "localStorage"] as const) {
            try {
              removeSavedBackup(window[store], backup);
            } catch {
              // Either storage area can be blocked independently.
            }
          }
        }
        if (!main.isConnected) return;

        form.leave();
        try {
          sessionStorage.setItem("studio-flash", flash);
        } catch {
          // The confirmation is optional.
        }
        buzz();
        window.location.href = "/admin";
      },
    };
  }

  return { whileBusy, beginSave, details };
}
export type PaintingSave = ReturnType<
  ReturnType<typeof createSession>["beginSave"]
>;
