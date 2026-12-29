import { $ } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import {
  parseInstagram,
  readInstagram,
  type ParsedInstagram,
} from "../../lib/instagram";
import { renderPlaquePdf } from "../../lib/plaque-pdf";
import { retryUrl } from "../../lib/photo-source";
import { reportError } from "../../lib/report";
import { INSTAGRAM_PATH } from "../../lib/studio-settings";
import { openSetting, type OpenSetting } from "../StudioSettings";
import { onStudioPage, setStatus } from "./common";

const STUDIO_IG_KEY = "studio-instagram-v1";
type Profile = ParsedInstagram | null;

function practiceProfile(baked: Profile): Profile {
  try {
    const raw = localStorage.getItem(STUDIO_IG_KEY);
    // Empty means she removed the baked profile in this browser.
    if (raw === "") return null;
    return raw === null ? baked : (readInstagram(raw) ?? baked);
  } catch {
    return baked; // Storage blocked.
  }
}

function rememberPractice(handle: string | null): void {
  try {
    if (handle === null) localStorage.removeItem(STUDIO_IG_KEY);
    else localStorage.setItem(STUDIO_IG_KEY, handle);
  } catch {
    // Storage blocked. The preview still works for this visit.
  }
}

function printWith(...classes: [Element, string][]): void {
  for (const [el, name] of classes) el.classList.add(name);
  window.addEventListener(
    "afterprint",
    () => {
      for (const [el, name] of classes) el.classList.remove(name);
    },
    { once: true },
  );
  window.print();
}

/** The plaque, PDF and painted card all follow the same preview. Hide the
 * old code immediately while a new one is being drawn. */
function wirePreview(baked: Profile) {
  const main = $("main");
  const line = $("plaque-ig");
  const link = $("plaque-ig-preview-link");
  const card = $("plaque-ig-card");
  const qr = $("plaque-ig-qr");
  const cardLink = $("plaque-ig-card-link");
  const printCard = $("plaque-ig-print");
  const print = $("plaque-print");
  const pdf = $("plaque-pdf");
  let preview = baked;
  let rendered = qr.querySelector("svg") ? baked?.url : undefined;
  let timer = 0;
  let preparingPdf = false;

  // A printed sign can't be repaired after the show. Keep the Instagram
  // card and painting codes independent of the plaque's image download.
  const section = $("sec-plaque");
  const hint = $("plaque-code-error");
  const qrImg = section.querySelector<HTMLImageElement>(".plaque-qr img");
  if (!qrImg) throw new Error("Missing plaque image");
  let invalid = false;
  const syncPrint = () => {
    const failed = qrImg.complete && !qrImg.naturalWidth;
    section.toggleAttribute(
      "data-ready",
      qrImg.complete && !failed && !invalid,
    );
    qrImg.hidden = failed;
    hint.hidden = !failed;
    print.textContent = failed ? "Retry plaque code" : "Print plaque";
    print.disabled = !qrImg.complete || (invalid && !failed);
    pdf.disabled = print.disabled || failed || preparingPdf;
  };
  qrImg.addEventListener("load", syncPrint);
  qrImg.addEventListener("error", syncPrint);
  print.addEventListener("click", () => {
    if (!qrImg.naturalWidth) {
      print.disabled = true;
      print.textContent = "Loading plaque code…";
      qrImg.src = retryUrl(qrImg.src);
      return;
    }
    printWith([main, "printing-plaque"]);
  });
  printCard.addEventListener("click", () => printWith([main, "printing-ig"]));
  pdf.addEventListener("click", async () => {
    const svgEl = main.querySelector(".plaque-sig svg");
    if (!(svgEl instanceof SVGElement)) return;
    const handle = preview?.handle ?? "";
    const label = pdf.textContent;
    pdf.disabled = preparingPdf = true;
    pdf.textContent = "Preparing PDF…";
    try {
      const bytes = await renderPlaquePdf({
        svgEl,
        qrImg,
        instagram: handle,
      });
      if (!pdf.isConnected) return;
      if (invalid || handle !== (preview?.handle ?? "")) {
        setStatus("The Instagram name changed. Download the plaque again.");
        return;
      }
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/pdf" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "barbara-straka-plaque-5x7.pdf";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      if (pdf.isConnected)
        setStatus(
          "Couldn't prepare the PDF — try again, or use Print plaque.",
          true,
        );
      reportError("studio.plaque_pdf_failed", err);
    } finally {
      preparingPdf = false;
      syncPrint();
      pdf.textContent = label;
    }
  });

  function showCard(ready: boolean) {
    card.hidden = !ready;
    printCard.disabled = !ready;
  }

  async function draw(profile: ParsedInstagram) {
    try {
      const { paintedQrSvg } = await import("../../lib/qr");
      if (preview !== profile || !qr.isConnected) return;
      qr.innerHTML = paintedQrSvg(profile.url);
      rendered = profile.url;
      cardLink.href = profile.url;
      cardLink.textContent = profile.handle;
      showCard(true);
    } catch (err) {
      if (preview !== profile || !qr.isConnected) return;
      reportError("studio.ig_qr_failed", err);
      setStatus(
        "Couldn’t prepare the Instagram code. Reload the page to try again.",
        true,
      );
    }
  }

  return function showPreview(next: Profile, typing = false) {
    preview = next;
    line.hidden = !next;
    line.classList.toggle("plaque-ig--long", (next?.handle.length ?? 0) > 22);
    link.href = next?.url ?? "https://www.instagram.com/";
    link.textContent = next?.handle ?? "";
    invalid = typing && next === null;
    syncPrint();
    window.clearTimeout(timer);
    const ready = next !== null && next.url === rendered;
    showCard(ready);
    if (!next || ready) return;
    if (typing) timer = window.setTimeout(() => void draw(next), 150);
    else void draw(next);
  };
}

function wireProfile(setting: OpenSetting, baked: Profile) {
  const add = $("plaque-ig-add");
  const savedRow = $("plaque-ig-saved");
  const link = $("plaque-ig-link");
  const linkText = $("plaque-ig-link-text");
  const edit = $("plaque-ig-edit");
  const remove = $("plaque-ig-remove");
  const form = $("plaque-ig-form");
  const input = $("plaque-ig-input");
  const save = $("plaque-ig-save");
  const cancel = $("plaque-ig-cancel");
  const error = $("plaque-ig-error");

  let saved: Profile;
  if (setting.mode === "practice") saved = practiceProfile(baked);
  else {
    const parsed = parseInstagram(setting.text);
    if (!parsed.ok) throw new Error(parsed.error);
    saved = parsed.value;
    rememberPractice(null);
  }
  const showPreview = wirePreview(baked);

  function setError(message = "") {
    error.textContent = message;
    error.hidden = !message;
    if (message) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
    } else input.removeAttribute("aria-invalid");
  }

  function showSaved(focus = true) {
    setError();
    form.hidden = true;
    add.hidden = !!saved;
    savedRow.hidden = !saved;
    if (saved) {
      link.href = saved.url;
      linkText.textContent = saved.handle;
    }
    showPreview(saved);
    if (focus) (saved ? edit : add).focus();
  }

  function startEditing() {
    add.hidden = savedRow.hidden = true;
    form.hidden = false;
    input.value = saved?.handle ?? "";
    // An empty new form can be cancelled to print the existing plaque.
    showPreview(saved, true);
    input.focus();
    input.select();
  }

  function setBusy(busy: boolean) {
    for (const control of [add, edit, remove, input, save, cancel])
      control.disabled = busy;
  }

  async function persist(next: Profile) {
    if (save.disabled) return;
    setBusy(true);
    try {
      if (setting.mode === "practice") {
        rememberPractice(next?.handle ?? (baked ? "" : null));
      } else {
        setStatus(next ? "Saving " + next.handle + "…" : "Removing Instagram…");
        await setting.save(
          next ? "Update Instagram handle" : "Remove Instagram handle",
          next ? next.handle + "\n" : "",
        );
        if (!form.isConnected) return;
        setStatus(
          next
            ? "Saved " +
                next.handle +
                " — plaque ready now, website updates in a few minutes."
            : "Instagram removed — your website updates in a few minutes.",
        );
      }
      saved = next;
    } catch (err) {
      if (form.isConnected) setStatus(errorMessage(err), true);
      reportError("studio.instagram_failed", err);
      return;
    } finally {
      setBusy(false);
    }
    showSaved();
  }

  // A partial URL must never turn into a different account on Save.
  // Only the explicit Remove button can clear a saved profile.
  function draft() {
    const raw = input.value.trim();
    const result = parseInstagram(raw);
    if (!result.ok) return result.error;
    if (!result.value || /^(?:https?|www\.?)$/i.test(raw))
      return "Type your @username or paste your Instagram link.";
    return result.value;
  }

  add.addEventListener("click", startEditing);
  edit.addEventListener("click", startEditing);
  remove.addEventListener("click", () => void persist(null));
  cancel.addEventListener("click", () => showSaved());
  input.addEventListener("input", () => {
    setError();
    const result = draft();
    showPreview(typeof result === "string" ? null : result, true);
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !save.disabled) {
      event.preventDefault();
      showSaved();
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (save.disabled) return;
    const result = draft();
    if (typeof result === "string") setError(result);
    else if (result.handle === saved?.handle) showSaved();
    else void persist(result);
  });
  setBusy(false);
  showSaved(false);
}

async function loadPlaque() {
  const section = $("sec-plaque");
  const print = $("plaque-print");
  for (const button of section.querySelectorAll("button"))
    button.disabled = true;
  try {
    const setting = await openSetting(INSTAGRAM_PATH);
    if (section.isConnected)
      wireProfile(setting, readInstagram(section.dataset.instagram ?? ""));
  } catch (err) {
    if (!section.isConnected) return;
    print.textContent = "Retry loading plaque";
    print.disabled = false;
    print.addEventListener(
      "click",
      () => {
        setStatus("");
        print.textContent = "Loading plaque…";
        void loadPlaque();
      },
      { once: true },
    );
    setStatus(
      "Couldn’t check Instagram. Retry loading the plaque before printing.",
      true,
    );
    reportError("studio.instagram_load_failed", err);
  }
}

onStudioPage("qr-print", () => {
  const main = $("main");
  const codes = $("sec-qr");
  $("qr-print").addEventListener("click", () =>
    printWith([main, "printing-codes"]),
  );
  for (const button of codes.querySelectorAll(".qr-print-one")) {
    const card = button.closest(".qr-card");
    if (card)
      button.addEventListener("click", () =>
        printWith(
          [main, "printing-codes"],
          [codes, "printing-one"],
          [card, "print-this"],
        ),
      );
  }
  void loadPlaque();
});
