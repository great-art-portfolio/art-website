import { dollarsToCents, formatPriceCAD } from "../../lib/money";
import { formatDimensions } from "../../lib/dims";
import { buildShareCaption } from "../../lib/share-caption";
import { $, maybe } from "../../lib/dom";
import { readDims } from "./fields";

export function createPreview() {
  function escHtml(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * Last HTML written to each preview node, so unchanged fields are skipped.
   * Updates don't fade because a fade on every keystroke looks like flashing.
   */
  const previewShown = new WeakMap<HTMLElement, string>();

  function setPreviewHtml(el: HTMLElement, html: string): void {
    // Compare against the stored string. Reading innerHTML back can change
    // quoting.
    if (previewShown.get(el) === html) return;
    previewShown.set(el, html);
    el.innerHTML = html;
  }

  /** Updates the buyer preview from the form fields. */
  function refreshPreview(): void {
    const title = $("de-title").value.trim();
    const priceRaw = $("de-price").value.trim();
    setPreviewHtml($("pv-title"), escHtml(title === "" ? "Untitled" : title));
    const cents = dollarsToCents(Number(priceRaw));
    setPreviewHtml(
      $("pv-price"),
      escHtml(cents === null ? "Price?" : formatPriceCAD(cents)),
    );
    const { widthIn, heightIn, depthIn } = readDims();
    const medium = $("de-medium").value.trim();
    const meta = [
      medium === "" ? undefined : medium,
      formatDimensions(widthIn, heightIn, depthIn),
    ]
      .filter((s) => s !== undefined && s !== "")
      .join(" · ");
    setPreviewHtml($("pv-meta"), escHtml(meta));
    const raw = $("de-desc").value;
    setPreviewHtml(
      $("pv-desc"),
      raw
        .split(/\n\s*\n/)
        .map((para) => para.trim())
        .filter((para) => para !== "")
        .map((para) => `<p>${escHtml(para)}</p>`)
        .join(""),
    );
    // Alt text isn't visible, but the preview photos get it so screen readers
    // announce what buyers will hear.
    const altText = $("de-alt").value.trim();
    const liveAlt =
      altText === "" ? ($("pv-title").textContent ?? "Painting") : altText;
    for (const sel of ["#de-photo-preview", "#photo-wrap img"]) {
      const img = document.querySelector<HTMLImageElement>(sel);
      if (img !== null) img.alt = liveAlt;
    }
    const sold = document.querySelector<HTMLElement>("#photo-wrap .badge.sold");
    if (sold) sold.hidden = !$("de-sold").checked;
    refreshShareCaption();
  }

  /** The share caption follows the preview until it's edited by hand. After
   * that the custom text is kept for the visit. The caption is built from the
   * preview nodes rather than re-reading the fields. */
  let shareDirty = false;

  function refreshShareCaption(): void {
    const box = maybe("de-share-text");
    if (box === null || shareDirty) return;
    // Rebuild the price from the field so the caption matches the buyer
    // page even while the preview shows "Price?".
    const cents = dollarsToCents(Number(maybe("de-price")?.value.trim() ?? ""));
    const caption = buildShareCaption({
      title: maybe("pv-title")?.textContent ?? "",
      sold: maybe("de-sold")?.checked ?? false,
      priceLabel: cents === null ? null : formatPriceCAD(cents),
      meta: maybe("pv-meta")?.textContent ?? "",
      labelPath: document.getElementById("main")?.dataset.labelPath ?? "",
    });
    if (box.value !== caption) {
      clearShareStatus();
      box.value = caption;
    }
  }

  /** Shows share status inline. With toast set, it shows as a top toast like
   * the room's error toast and clears after four seconds. */
  let shareToastTimer = 0;
  function sayShare(msg: string, toast = false): void {
    const el = maybe("de-share-status");
    if (el === null) return;
    window.clearTimeout(shareToastTimer);
    el.classList.remove("toast-out");
    el.textContent = msg;
    if (toast) el.dataset.tone = "toast";
    else delete el.dataset.tone;
    el.classList.remove("toast-in");
    void el.offsetWidth;
    el.classList.add("toast-in");
    if (!toast) return;
    shareToastTimer = window.setTimeout(() => {
      const live = document.getElementById("de-share-status");
      if (live !== el) return;
      live.classList.add("toast-out");
      shareToastTimer = window.setTimeout(() => {
        const gone = document.getElementById("de-share-status");
        if (gone !== el) return;
        gone.textContent = "";
        delete gone.dataset.tone;
        gone.classList.remove("toast-in", "toast-out");
      }, 260);
    }, 4000);
  }

  function clearShareStatus(): void {
    const el = maybe("de-share-status");
    if (el?.textContent) sayShare("");
  }

  /** Whether the share sheet accepts image files, probed with an empty file. */
  function canFileShare(): boolean {
    try {
      return (
        typeof navigator.share === "function" &&
        (typeof navigator.canShare !== "function" ||
          navigator.canShare({
            files: [new File([], "probe.jpg", { type: "image/jpeg" })],
          }))
      );
    } catch {
      return false;
    }
  }

  /** Social share helper: a prefilled caption plus the photo. Only published
   * edit rooms have it, since drafts have no live URL yet. */
  function initShare(sharePhotoUrl: () => string): void {
    const section = maybe("de-share");
    const box = maybe("de-share-text");
    const send = maybe("de-share-send");
    const save = maybe("de-share-photo");
    const copy = maybe("de-share-copy");
    if (
      section === null ||
      box === null ||
      send === null ||
      save === null ||
      copy === null
    ) {
      return;
    }
    const slug = document.getElementById("main")?.dataset.slug ?? "";
    box.addEventListener("input", () => {
      shareDirty = true;
      clearShareStatus();
    });
    // Without file sharing, hide the button and show the manual steps.
    if (!canFileShare()) {
      send.hidden = true;
      const hint = maybe("de-share-hint");
      if (hint !== null) {
        hint.textContent =
          "This browser can't share photos directly — save the photo, then post it with the words above.";
      }
    }
    const name = `${slug === "" ? "painting" : slug}.jpg`;
    // Preparing a JPEG can take long enough to replace the photo, edit
    // the caption or open another painting. Both actions use one snapshot.
    const exportPhoto = async (action: "Share" | "Save photo") => {
      const url = sharePhotoUrl();
      if (url === "") {
        sayShare("No photo to share yet.");
        return;
      }
      const title = maybe("pv-title")?.textContent ?? "Painting";
      const text = box.value;
      const changed = () =>
        sharePhotoUrl() !== url ||
        box.value !== text ||
        maybe("pv-title")?.textContent !== title;
      sayShare(action === "Share" ? "Opening…" : "Preparing photo…");
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`photo ${res.status}`);
        const { asJpeg } = await import("../../lib/image");
        const jpeg = await asJpeg(await res.blob());
        if (!section.isConnected) return;
        if (changed()) {
          sayShare(
            `The painting changed. Check the photo and words, then tap ${action} again.`,
          );
          return;
        }
        if (action === "Share") {
          await navigator.share({
            files: [new File([jpeg], name, { type: "image/jpeg" })],
            title,
            text,
          });
          if (section.isConnected && !changed()) sayShare("Shared.");
          return;
        }
        const objectUrl = URL.createObjectURL(jpeg);
        const a = document.createElement("a");
        a.href = objectUrl;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
        sayShare("Photo saved — post it with the words above.", true);
      } catch (err) {
        if (!section.isConnected || changed()) return;
        if (action === "Save photo") {
          sayShare("Couldn't save the photo — try again.");
        } else if (err instanceof DOMException && err.name === "AbortError") {
          // The share sheet was dismissed.
          sayShare("");
        } else {
          sayShare("That didn't share — save the photo and post it by hand.");
        }
      }
    };
    send.addEventListener("click", () => void exportPhoto("Share"));
    save.addEventListener("click", () => void exportPhoto("Save photo"));
    copy.addEventListener("click", () => {
      const text = box.value;
      const current = () => section.isConnected && box.value === text;
      const byHand = () => {
        if (!current()) return;
        box.focus();
        box.select();
        sayShare("Couldn't copy — hold the words to copy them by hand.");
      };
      if (typeof navigator.clipboard?.writeText !== "function") {
        byHand();
        return;
      }
      navigator.clipboard.writeText(text).then(() => {
        if (current()) sayShare("Copied.");
      }, byHand);
    });
    section.hidden = false;
  }

  return { refreshPreview, initShare, clearShareStatus };
}
