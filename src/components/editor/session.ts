import { editDetails } from "../DetailPhotos";
import { type PendingUpload, removeSavedBackup } from "../../lib/autosave";
import { maybeButton } from "../../lib/dom";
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
  const details = editDetails((msg) => setStatus(msg, true));
  /** Shows a tap answered at once: the button reads "Saving…" with a slim
   * moving bar and ignores more taps until the work ends. */
  async function whileBusy(
    id: "de-save" | "de-save-draft" | "de-publish" | "de-visibility",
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
      if (control !== btn) control.setAttribute("disabled", "");
    const idle = btn.textContent ?? "";
    btn.dataset.busy = "";
    btn.setAttribute("aria-busy", "true");
    btn.textContent = label;
    try {
      if ((await photos.photoSettled()) && btn.isConnected) await run(save);
    } finally {
      // A successful save in a second tab may have cleared this room's
      // backup while we waited for the response.
      if (!form.leaving && btn.isConnected) form.saveBackup();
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
