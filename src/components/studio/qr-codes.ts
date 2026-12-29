import { INSTAGRAM_PATH } from "../../lib/studio-settings";
import { openSetting, type OpenSetting } from "../StudioSettings";
import { errorMessage } from "../../lib/errors";
import {
  parseInstagram,
  readInstagram,
  type ParsedInstagram,
} from "../../lib/instagram";
import { renderPlaquePdf } from "../../lib/plaque-pdf";
import { reportError } from "../../lib/report";
import { onStudioPage, setStatus, useOverlayMode } from "./common";

onStudioPage("qr-print", () => {
  const main = document.getElementById("main");
  const printWith = (classes: { el: Element | null; name: string }[]): void => {
    for (const { el, name } of classes) el?.classList.add(name);
    const done = (): void => {
      for (const { el, name } of classes) el?.classList.remove(name);
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };
  const plaqueBtn = document.getElementById("plaque-print");
  if (plaqueBtn !== null && plaqueBtn.dataset.wired !== "1") {
    plaqueBtn.dataset.wired = "1";
    plaqueBtn.addEventListener("click", () => {
      printWith([{ el: main, name: "printing-plaque" }]);
    });
  }

  const STUDIO_IG_KEY = "studio-instagram-v1";
  const secPlaque = document.getElementById("sec-plaque");
  const igAdd = document.getElementById("plaque-ig-add");
  const igSaved = document.getElementById("plaque-ig-saved");
  const igLink = document.getElementById("plaque-ig-link");
  const igLinkText = document.getElementById("plaque-ig-link-text");
  const igEdit = document.getElementById("plaque-ig-edit");
  const igRemove = document.getElementById("plaque-ig-remove");
  const igForm = document.getElementById("plaque-ig-form");
  const igInput = document.getElementById("plaque-ig-input");
  const igSave = document.getElementById("plaque-ig-save");
  const igCancel = document.getElementById("plaque-ig-cancel");
  const igError = document.getElementById("plaque-ig-error");
  const igPreview = document.getElementById("plaque-ig");
  const igPreviewLink = document.getElementById("plaque-ig-preview-link");
  const igCard = document.getElementById("plaque-ig-card");
  const igQr = document.getElementById("plaque-ig-qr");
  const igCardLink = document.getElementById("plaque-ig-card-link");
  const igPrintBtn = document.getElementById("plaque-ig-print");
  const pdfBtn = document.getElementById("plaque-pdf");

  if (secPlaque !== null && secPlaque.dataset.wired !== "1") {
    secPlaque.dataset.wired = "1";
    const bakedIg = readInstagram(secPlaque.dataset.instagram ?? "");

    let savedIg: ParsedInstagram | null = bakedIg;
    let previewIg: ParsedInstagram | null = bakedIg;
    let editing = false;
    let instagram: OpenSetting | undefined;
    let saving = false;
    let qrTimer = 0;
    let renderedQrUrl =
      bakedIg !== null && igQr?.querySelector("svg") !== null
        ? bakedIg.url
        : "";
    let qrGen = 0;

    const readLocalIg = (): {
      hasOverride: boolean;
      value: ParsedInstagram | null;
    } => {
      let raw: string | null;
      try {
        raw = window.localStorage.getItem(STUDIO_IG_KEY);
      } catch {
        return { hasOverride: false, value: null };
      }
      if (raw === null) return { hasOverride: false, value: null };
      if (raw === "") return { hasOverride: true, value: null };
      const parsed = readInstagram(raw);
      return parsed === null
        ? { hasOverride: false, value: null }
        : { hasOverride: true, value: parsed };
    };

    const writeLocalIg = (next: ParsedInstagram | null): void => {
      try {
        if (next === null && bakedIg === null) {
          window.localStorage.removeItem(STUDIO_IG_KEY);
        } else {
          window.localStorage.setItem(STUDIO_IG_KEY, next?.handle ?? "");
        }
      } catch {
        // Storage blocked in private browsing; state remains for this visit.
      }
    };

    const clearLocalIg = (): void => {
      try {
        window.localStorage.removeItem(STUDIO_IG_KEY);
      } catch {
        // Ignore storage unavailability.
      }
    };

    const clearError = (): void => {
      if (igError !== null) {
        igError.textContent = "";
        igError.hidden = true;
      }
      if (igInput instanceof HTMLInputElement) {
        igInput.removeAttribute("aria-invalid");
      }
    };

    const showError = (msg: string): void => {
      if (igError !== null) {
        igError.textContent = msg;
        igError.hidden = false;
      }
      if (igInput instanceof HTMLInputElement) {
        igInput.setAttribute("aria-invalid", "true");
      }
    };

    const syncQrCard = (
      next: ParsedInstagram | null,
      debounce = false,
    ): void => {
      window.clearTimeout(qrTimer);
      qrTimer = 0;
      // Invalidate in-flight renders now, including during the debounce.
      const gen = ++qrGen;
      if (igCard === null || igQr === null) return;
      const ready =
        next !== null &&
        next.url === renderedQrUrl &&
        igQr.querySelector("svg") !== null;
      igCard.hidden = !ready;
      if (igPrintBtn instanceof HTMLButtonElement) igPrintBtn.disabled = !ready;
      if (next === null || ready) return;
      const renderNow = (): void => {
        void import("../../lib/qr")
          .then(({ paintedQrSvg }) => {
            if (gen !== qrGen || !igQr.isConnected) return;
            igQr.innerHTML = paintedQrSvg(next.url);
            renderedQrUrl = next.url;
            if (igCardLink instanceof HTMLAnchorElement) {
              igCardLink.href = next.url;
              igCardLink.textContent = next.handle;
            }
            igCard.hidden = false;
            if (igPrintBtn instanceof HTMLButtonElement)
              igPrintBtn.disabled = false;
          })
          .catch((err: unknown) => {
            if (gen !== qrGen || !igQr.isConnected) return;
            reportError("studio.ig_qr_failed", err);
            setStatus(
              "Couldn’t prepare the Instagram code. Reload the page to try again.",
              true,
            );
          });
      };
      if (debounce) {
        qrTimer = window.setTimeout(renderNow, 150);
      } else {
        renderNow();
      }
    };

    const applyUi = (
      saved: ParsedInstagram | null,
      preview: ParsedInstagram | null,
      isEditing: boolean,
      debounceQr = false,
    ): void => {
      if (igAdd !== null) igAdd.hidden = saved !== null || isEditing;
      if (igSaved !== null) igSaved.hidden = saved === null || isEditing;
      if (igForm !== null) igForm.hidden = !isEditing;
      if (saved !== null) {
        if (igLink instanceof HTMLAnchorElement) igLink.href = saved.url;
        if (igLinkText !== null) igLinkText.textContent = saved.handle;
      }
      if (igPreview !== null) {
        igPreview.hidden = preview === null;
        igPreview.classList.toggle(
          "plaque-ig--long",
          (preview?.handle.length ?? 0) > 22,
        );
        if (igPreviewLink instanceof HTMLAnchorElement) {
          igPreviewLink.href = preview?.url ?? "https://www.instagram.com/";
          igPreviewLink.textContent = preview?.handle ?? "";
        }
      }
      syncQrCard(preview, debounceQr);
    };

    void (async () => {
      try {
        const setting = await openSetting(INSTAGRAM_PATH, useOverlayMode);
        if (!secPlaque.isConnected) return;
        if (setting.mode === "practice") {
          const localOverride = readLocalIg();
          if (localOverride.hasOverride) savedIg = localOverride.value;
        } else {
          const parsed = parseInstagram(setting.text);
          if (!parsed.ok) throw new Error(parsed.error);
          clearLocalIg();
          savedIg = parsed.value;
        }
        instagram = setting;
        previewIg = savedIg;
        applyUi(savedIg, previewIg, false);
        for (const button of [igAdd, igEdit, igRemove, plaqueBtn, pdfBtn]) {
          if (button instanceof HTMLButtonElement) button.disabled = false;
        }
      } catch (err: unknown) {
        if (secPlaque.isConnected)
          setStatus(
            "Couldn't check Instagram. Reload before editing or printing the plaque.",
            true,
          );
        reportError("studio.instagram_load_failed", err);
      }
    })();

    const openEditor = (): void => {
      if (saving) return;
      editing = true;
      clearError();
      if (igInput instanceof HTMLInputElement) {
        igInput.value = savedIg?.handle ?? "";
      }
      applyUi(savedIg, previewIg, true);
      if (igInput instanceof HTMLInputElement) {
        igInput.focus();
        igInput.select();
      }
    };

    const cancelEditor = (): void => {
      if (saving) return;
      editing = false;
      previewIg = savedIg;
      clearError();
      applyUi(savedIg, previewIg, false);
      if (savedIg !== null && igEdit instanceof HTMLElement) {
        igEdit.focus();
      } else if (igAdd instanceof HTMLElement) {
        igAdd.focus();
      }
    };

    const setBusy = (busy: boolean): void => {
      if (igInput instanceof HTMLInputElement) igInput.disabled = busy;
      if (igSave instanceof HTMLButtonElement) igSave.disabled = busy;
      if (igRemove instanceof HTMLButtonElement) igRemove.disabled = busy;
      if (igCancel instanceof HTMLButtonElement) igCancel.disabled = busy;
    };

    const applyLocalSave = (next: ParsedInstagram | null): boolean => {
      writeLocalIg(next);
      savedIg = next;
      previewIg = next;
      editing = false;
      if (!secPlaque.isConnected) return false;
      clearError();
      applyUi(savedIg, previewIg, false);
      return true;
    };

    const persistInstagram = async (
      next: ParsedInstagram | null,
    ): Promise<boolean> => {
      if (saving || !instagram) return false;
      saving = true;
      setBusy(true);
      try {
        if (instagram.mode === "practice") {
          return applyLocalSave(next);
        }
        setStatus(
          next === null
            ? "Removing Instagram… (live in a few minutes)"
            : `Saving ${next.handle}… (live in a few minutes)`,
        );
        await instagram.save(
          next === null ? "Remove Instagram handle" : "Update Instagram handle",
          next === null ? "" : `${next.handle}\n`,
        );
        clearLocalIg();
        savedIg = next;
        previewIg = next;
        editing = false;
        if (!secPlaque.isConnected) return false;
        clearError();
        applyUi(savedIg, previewIg, false);
        setStatus(
          next === null
            ? "Instagram removed — your website updates in a few minutes."
            : `Saved ${next.handle} — plaque ready now, website updates in a few minutes.`,
        );
        return true;
      } catch (err: unknown) {
        if (secPlaque.isConnected) {
          setStatus(errorMessage(err), true);
        }
        reportError("studio.instagram_failed", err);
        return false;
      } finally {
        saving = false;
        setBusy(false);
      }
    };

    igAdd?.addEventListener("click", () => openEditor());
    igEdit?.addEventListener("click", () => openEditor());
    igCancel?.addEventListener("click", () => cancelEditor());

    if (igInput instanceof HTMLInputElement) {
      igInput.addEventListener("input", () => {
        clearError();
        const trimmed = igInput.value.trim();
        const res = parseInstagram(igInput.value);
        if (res.ok && !/^(?:https?|www\.?)$/i.test(trimmed)) {
          previewIg = res.value;
        } else {
          previewIg = savedIg;
        }
        applyUi(savedIg, previewIg, editing, true);
      });
    }

    if (igForm instanceof HTMLFormElement) {
      igForm.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          cancelEditor();
        }
      });
      igForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (saving) return;
        const raw = igInput instanceof HTMLInputElement ? igInput.value : "";
        const res = parseInstagram(raw);
        if (!res.ok) {
          showError(res.error);
          if (igInput instanceof HTMLInputElement) igInput.focus();
          return;
        }
        if (res.value === null && savedIg === null) {
          showError("Type your @username or paste your Instagram link.");
          if (igInput instanceof HTMLInputElement) igInput.focus();
          return;
        }
        if (res.value?.handle === savedIg?.handle) {
          editing = false;
          previewIg = savedIg;
          clearError();
          applyUi(savedIg, previewIg, false);
          if (igEdit instanceof HTMLElement) igEdit.focus();
          return;
        }
        void persistInstagram(res.value).then((ok) => {
          if (!ok) return;
          if (savedIg !== null && igEdit instanceof HTMLElement) {
            igEdit.focus();
          } else if (igAdd instanceof HTMLElement) {
            igAdd.focus();
          }
        });
      });
    }

    igRemove?.addEventListener("click", () => {
      if (saving) return;
      void persistInstagram(null).then((ok) => {
        if (ok && igAdd instanceof HTMLElement) igAdd.focus();
      });
    });

    if (igPrintBtn !== null) {
      igPrintBtn.addEventListener("click", () => {
        if (igCard?.hidden !== false || renderedQrUrl !== previewIg?.url)
          return;
        printWith([{ el: main, name: "printing-ig" }]);
      });
    }

    if (pdfBtn instanceof HTMLButtonElement) {
      pdfBtn.addEventListener("click", () => {
        if (pdfBtn.disabled) return;
        const svgEl = document.querySelector(".plaque-sig svg");
        const qrImg = document.querySelector(".plaque-qr img");
        if (
          !(svgEl instanceof SVGElement) ||
          !(qrImg instanceof HTMLImageElement)
        )
          return;
        const label = pdfBtn.textContent ?? "Download 5\u00D77\u2033 PDF";
        pdfBtn.disabled = true;
        pdfBtn.textContent = "Preparing PDF\u2026";
        void renderPlaquePdf({
          svgEl,
          qrImg,
          instagram: previewIg?.handle ?? "",
        })
          .then((pdfBytes) => {
            const url = URL.createObjectURL(
              new Blob([pdfBytes], { type: "application/pdf" }),
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = "barbara-straka-plaque-5x7.pdf";
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
          })
          .catch((err: unknown) => {
            setStatus(
              "Couldn't prepare the PDF — try again, or use Print plaque.",
              true,
            );
            reportError("studio.plaque_pdf_failed", err);
          })
          .finally(() => {
            pdfBtn.disabled = false;
            pdfBtn.textContent = label;
          });
      });
    }
  }

  const printBtn = document.getElementById("qr-print");
  if (printBtn !== null && printBtn.dataset.wired !== "1") {
    printBtn.dataset.wired = "1";
    printBtn.addEventListener("click", () => {
      printWith([{ el: main, name: "printing-codes" }]);
    });
  }
  // Per-card buttons print just their card.
  for (const el of document.querySelectorAll("#sec-qr .qr-print-one")) {
    if (!(el instanceof HTMLButtonElement) || el.dataset.wired === "1")
      continue;
    el.dataset.wired = "1";
    el.addEventListener("click", () => {
      const sec = document.getElementById("sec-qr");
      const card = el.closest(".qr-card");
      if (sec === null || card === null) return;
      printWith([
        { el: main, name: "printing-codes" },
        { el: sec, name: "printing-one" },
        { el: card, name: "print-this" },
      ]);
    });
  }
});
