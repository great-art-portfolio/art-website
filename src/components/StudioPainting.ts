/** Draft and edit rooms. Both render the shared PaintingDetail layout, so the
 * editor matches the buyer page. Saving commits the .md, photo, and AR
 * models. Local dev without a token uses the practice overlay. */
import {
  api,
  existingTitles,
  getApiToken,
  LIST_FAILED,
  uniqueSlug,
} from "../lib/api";
import { loadImageFile, prepareImage, smallJpegDataUrl } from "../lib/image";
import { isNoop, rotateQuad, type PhotoFix } from "../lib/photo-fix";
import { editDetails } from "./DetailPhotos";
import { openPhotoFix } from "./PhotoFix";

import { dollarsToCents, formatPriceCAD } from "../lib/money";
import { formatDimensions } from "../lib/dims";
import { titleConflictMessage } from "../lib/painting-titles";
import { isTitleTaken, slugifyTitle } from "../lib/site";
import { buildShareCaption } from "../lib/share-caption";
import {
  appendSlugHistory,
  buildMarkdown,
  formatAlerts,
  isPublishDue,
  markPublication,
  measurement,
  modelUpdate,
  parseAlerts,
  normalizePublishOn,
  parsePainting,
  patchPainting,
  scheduleHint,
  setTrash,
  todayKey,
  type AlertChoice,
  type PaintingEdits,
  type ParsedPainting,
  DEFAULT_DESCRIPTION,
} from "../lib/painting-edit";
import {
  arModes,
  loadArTooling,
  loadModelViewer,
  wireWallAr,
} from "../lib/vendor-loader";
import {
  backupTextFields,
  readBackup,
  readUpload,
  type PendingUpload,
  type RoomBackup,
} from "../lib/autosave";
import {
  languagesLabel,
  SITE_LANGUAGES,
  translationFor,
} from "../lib/translations";
import { $, isLocalPreview, maybe, maybeButton, studioMode } from "../lib/dom";
import { errorMessage } from "../lib/errors";
import {
  practiceDelete,
  practiceUpsert,
  type PracticePainting,
} from "../lib/practice";
import { reportError } from "../lib/report";

/** Toast that fades in and dismisses itself. One timer drives both phases. */
let statusTimer = 0;
function setStatus(msg: string, isError = false): void {
  // Agents see every error she was shown (pnpm logs --event studio.shown).
  if (isError) reportError("studio.shown", new Error(msg), {}, "warn");
  const el = maybe("de-status");
  if (el === null) return;
  window.clearTimeout(statusTimer);
  el.classList.remove("toast-out");
  el.textContent = msg;
  el.dataset.tone = isError ? "error" : "ok";
  el.classList.remove("toast-in");
  void el.offsetWidth;
  el.classList.add("toast-in");
  statusTimer = window.setTimeout(() => {
    const live = document.getElementById("de-status");
    if (live === null) return;
    live.classList.add("toast-out");
    statusTimer = window.setTimeout(() => {
      const gone = document.getElementById("de-status");
      if (gone === null) return;
      gone.textContent = "";
      gone.classList.remove("toast-in", "toast-out");
    }, 260);
  }, 6000);
}

/** Confirm the actual mailing choice, including one saved with a draft. */
function confirmPublish(title: string, email: boolean): boolean {
  return window.confirm(
    `Publish "${title}" now? It goes live on the site in a few minutes.${email ? announcementNote : ""}`,
  );
}

/** True when saves should go to the localStorage practice overlay. A stored
 * token commits for real, and under `pnpm dev:studio` the local content API
 * writes the working tree without one. */
async function useOverlayMode(): Promise<boolean> {
  if (!isLocalPreview() || getApiToken() !== "") return false;
  return !(await api.localBackend());
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

// Photo state: the prepared upload blob, its rotation, and the preview models
// built from it. The models are rebuilt whenever any of these change.
let loadedImage: HTMLImageElement | null = null;
let preparedBlob: Blob | null = null;
let lastPreviewUrl: string | null = null;
let rotation: 0 | 90 | 180 | 270 = 0;
/** Crop & adjust on the loaded photo, kept through rotations. */
let fix: PhotoFix | null = null;
let photoGen = 0;
let roomGen = 0;
let uploadGen = 0;
let arBuildGen = 0;
let viewerGen = 0;
let previewModels: { sig: string; glb: Blob; usdz: Blob } | null = null;
let photoReplaced = false;
let details: ReturnType<typeof editDetails>;
// One pending operation for the displayed photo, including edits made
// after the initial upload. Only the latest export can replace the preview.
let photoReady: Promise<void> | null = null;
let photoError = "";
let refixPending = false;

async function photoSettled(): Promise<boolean> {
  const room = roomGen;
  if (refixPending) void preparePhoto();
  if (photoReady !== null) {
    setStatus("Getting the photo ready…");
    await photoReady;
  }
  if (room !== roomGen) return false;
  if (photoError !== "") {
    setStatus(photoError, true);
    return false;
  }
  return true;
}

interface Dims {
  widthIn: number | null;
  heightIn: number | null;
  depthIn: number | null;
}

/** A painting file's stem ("src/content/paintings/x.md" → "x"). Kept here:
 * lib/ar has one too, but importing it would pull three.js into the page. */
const stemOf = (mdPath: string): string =>
  mdPath.replace(/^.*\//, "").replace(/\.md$/, "");

function readDims(): Dims {
  return {
    widthIn: measurement($("de-w").value),
    heightIn: measurement($("de-h").value),
    depthIn: measurement($("de-d").value),
  };
}

function modelSig(): string | null {
  if (preparedBlob === null) return null;
  const { widthIn, heightIn, depthIn } = readDims();
  return [photoGen, rotation, widthIn, heightIn, depthIn].map(String).join("|");
}

function preparePhoto(file?: File): Promise<void> {
  clearSuggestions(file !== undefined);
  window.clearTimeout(arBuildTimer);
  refixPending = false;
  const gen = ++uploadGen;
  arBuildGen += 1;
  photoError = "";
  if (file) {
    loadedImage = null;
    rotation = 0;
    fix = null;
  }
  // Neither the helper nor a failed replacement should use the last JPEG.
  preparedBlob = null;
  previewModels = null;
  photoReady = renderPhoto(gen, file)
    .catch((err: unknown) => {
      if (gen !== uploadGen) return;
      photoError = `${errorMessage(err)}.${file ? heicHint(file) : ""} Choose a photo again before saving.`;
      setStatus(photoError, true);
    })
    .finally(() => {
      if (gen === uploadGen) photoReady = null;
    });
  return photoReady;
}

async function renderPhoto(gen: number, file?: File): Promise<void> {
  const img = file ? await loadImageFile(file) : loadedImage;
  if (gen !== uploadGen || img === null) return;
  loadedImage = img;
  const { widthIn, heightIn } = readDims();
  const prepared = await prepareImage(img, rotation, fix, {
    widthIn,
    heightIn,
  });
  if (gen !== uploadGen) {
    URL.revokeObjectURL(prepared.previewUrl);
    return;
  }
  if (lastPreviewUrl !== null) URL.revokeObjectURL(lastPreviewUrl);
  preparedBlob = prepared.blob;
  photoGen += 1;
  previewModels = null;
  photoReplaced = true;
  lastPreviewUrl = prepared.previewUrl;
  showPhoto(
    prepared.previewUrl,
    prepared.width,
    prepared.height,
    prepared.blob.size,
  );
  await autoBuildAr();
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
  box.value = buildShareCaption({
    title: maybe("pv-title")?.textContent ?? "",
    sold: maybe("de-sold")?.checked ?? false,
    priceLabel: cents === null ? null : formatPriceCAD(cents),
    meta: maybe("pv-meta")?.textContent ?? "",
    slug: document.getElementById("main")?.dataset.slug ?? "",
  });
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
    if (live === null) return;
    live.classList.add("toast-out");
    shareToastTimer = window.setTimeout(() => {
      const gone = document.getElementById("de-share-status");
      if (gone === null) return;
      gone.textContent = "";
      delete gone.dataset.tone;
      gone.classList.remove("toast-in", "toast-out");
    }, 260);
  }, 4000);
}

/** URL of the displayed photo, honoring srcset, or "" when there's none. */
function sharePhotoUrl(): string {
  if (photoReady !== null || photoError !== "" || refixPending) return "";
  // currentSrc may still describe the old picture until the next paint.
  if (lastPreviewUrl !== null) return lastPreviewUrl;
  const img = document.querySelector("#photo-wrap img");
  if (!(img instanceof HTMLImageElement)) return "";
  return img.currentSrc === "" ? img.src : img.currentSrc;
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
function initShare(): void {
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
  send.addEventListener("click", () => {
    const url = sharePhotoUrl();
    if (url === "") {
      sayShare("No photo to share yet.");
      return;
    }
    sayShare("Opening…");
    const title = maybe("pv-title")?.textContent ?? "Painting";
    window
      .fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`photo ${res.status}`);
        return res.blob();
      })
      .then((blob) => import("../lib/image").then(({ asJpeg }) => asJpeg(blob)))
      .then((blob) =>
        navigator.share({
          files: [
            new File([blob], `${slug === "" ? "painting" : slug}.jpg`, {
              type: "image/jpeg",
            }),
          ],
          title,
          text: box.value,
        }),
      )
      .then(
        () => sayShare("Shared."),
        (err: unknown) => {
          // The share sheet was dismissed.
          if (err instanceof DOMException && err.name === "AbortError") {
            sayShare("");
            return;
          }
          sayShare("That didn't share — save the photo and post it by hand.");
        },
      );
  });
  save.addEventListener("click", () => {
    const url = sharePhotoUrl();
    if (url === "") {
      sayShare("No photo to share yet.");
      return;
    }
    const name = `${slug === "" ? "painting" : slug}.jpg`;
    window
      .fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`photo ${res.status}`);
        return res.blob();
      })
      .then((blob) => import("../lib/image").then(({ asJpeg }) => asJpeg(blob)))
      .then((jpeg) => {
        if (!section.isConnected) return;
        const objectUrl = URL.createObjectURL(jpeg);
        const a = document.createElement("a");
        a.href = objectUrl;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
        sayShare("Photo saved — post it with the words above.", true);
      })
      .catch(() => {
        if (section.isConnected) {
          sayShare("Couldn't save the photo — try again.");
        }
      });
  });
  copy.addEventListener("click", () => {
    const byHand = () => {
      box.focus();
      box.select();
      sayShare("Couldn't copy — hold the words to copy them by hand.");
    };
    if (typeof navigator.clipboard?.writeText !== "function") {
      byHand();
      return;
    }
    navigator.clipboard
      .writeText(box.value)
      .then(() => sayShare("Copied."), byHand);
  });
  section.hidden = false;
}

function blobToFile(blob: Blob, name: string, type: string): File {
  return new File([blob], name, { type });
}

/** Shows the prepared photo everywhere this room displays one. */
function showPhoto(
  url: string,
  width: number,
  height: number,
  bytes: number,
): void {
  const draftImg = maybe("de-photo-preview");
  if (draftImg !== null) {
    draftImg.src = url;
    draftImg.hidden = false;
    $("de-photo-empty").hidden = true;
    $("de-photo-tools").hidden = false;
  }
  const frameImg = document.querySelector<HTMLImageElement>("#photo-wrap img");
  if (frameImg !== null) {
    // The room photo is a responsive <picture>. Setting src alone leaves
    // the old AVIF/WebP candidates showing, so drop the sources and the
    // srcset first.
    for (const source of frameImg.parentElement?.querySelectorAll("source") ??
      [])
      source.remove();
    frameImg.removeAttribute("srcset");
    frameImg.removeAttribute("sizes");
    frameImg.src = url;
    frameImg.width = width;
    frameImg.height = height;
    frameImg.style.setProperty("--ar", (width / height).toFixed(4));
  }
  const mb = bytes / 1048576;
  const size =
    mb >= 1
      ? `${mb.toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const meta = maybe("de-photo-meta");
  if (meta !== null)
    meta.textContent = `${width} × ${height} px · ${size} upload`;
}

/** A replacement can reach the repo before Pages has rebuilt its picture.
 * Display that JPEG without queuing a new upload or marking the room dirty. */
async function refreshSavedPhoto(
  main: HTMLElement,
  saved: ParsedPainting,
): Promise<boolean> {
  const version = saved.photoVersion || saved.uploadId;
  if (
    version === (main.dataset.photoVersion ?? "") ||
    photoReplaced ||
    photoReady !== null
  )
    return true;
  const gen = uploadGen;
  try {
    const blob = await api.getPhoto(`src/content/paintings/${saved.image}`);
    if (!blob) throw new Error("Missing saved photo");
    const img = await loadImageFile(blobToFile(blob, saved.image, blob.type));
    if (gen !== uploadGen || !main.isConnected) return true;
    loadedImage = img;
    lastPreviewUrl = URL.createObjectURL(blob);
    showPhoto(lastPreviewUrl, img.naturalWidth, img.naturalHeight, blob.size);
    return true;
  } catch (err) {
    if (gen !== uploadGen || !main.isConnected) return true;
    reportError("studio.photo_refresh_failed", err);
    setStatus(
      "The new photo couldn’t load. Reopen the painting before sharing it.",
      true,
    );
    return false;
  }
}

/** The photo Crop & adjust works on: the one she just chose, else (in
 * the edit room) the saved photo from the repo, else the one on screen. */
async function photoToFix(
  imagePath: string | null,
): Promise<HTMLImageElement | null> {
  if (loadedImage !== null) return loadedImage;
  let blob: Blob | null = null;
  if (imagePath !== null) {
    // The full-size photo or nothing: cropping the smaller web copy shown
    // on screen would replace her original with it on save.
    blob = await api.getPhoto(imagePath);
    if (blob === null) return null;
  }
  if (blob === null) {
    const img = document.querySelector<HTMLImageElement>("#photo-wrap img");
    const src =
      img === null ? "" : img.currentSrc !== "" ? img.currentSrc : img.src;
    if (src === "") return null;
    const res = await fetch(src);
    blob = res.ok ? await res.blob() : null;
  }
  if (blob === null) return null;
  return await loadImageFile(blobToFile(blob, "photo.jpg", blob.type));
}

/** Opens Crop & adjust and applies what she chooses. */
function initPhotoFix(imagePath: () => Promise<string | null>): void {
  const btn = maybe("de-fix");
  btn?.addEventListener("click", () => {
    if (btn.dataset.busy !== undefined) return;
    btn.dataset.busy = "";
    void (async () => {
      try {
        if (!(await photoSettled())) return;
        const gen = uploadGen;
        const img = await photoToFix(await imagePath());
        if (gen !== uploadGen || !btn.isConnected || btn.disabled) return;
        if (img === null) {
          setStatus("Couldn't open this photo to crop it.", true);
          return;
        }
        const chosen = await openPhotoFix(img, rotation, fix);
        if (chosen === null || gen !== uploadGen) return;
        loadedImage = img;
        fix = isNoop(chosen) ? null : chosen;
        await preparePhoto();
      } catch (err) {
        setStatus(errorMessage(err), true);
      } finally {
        delete btn.dataset.busy;
      }
    })();
  });
}

function heicHint(file: File): string {
  const name = (file.name ?? "").toLowerCase();
  const heic =
    file.type === "image/heic" ||
    file.type === "image/heif" ||
    name.endsWith(".heic") ||
    name.endsWith(".heif");
  return heic
    ? " This looks like HEIC — iPhones read it, but desktop browsers often don't. Re-upload from the phone or export as JPEG first."
    : "";
}

/** Rebuilds the AR models when the photo, rotation, or dimensions change.
 * Superseded runs exit early, and failures don't block saving. */
async function autoBuildAr(): Promise<void> {
  if (preparedBlob === null) return;
  const want = modelSig();
  if (want !== null && previewModels !== null && previewModels.sig === want)
    return;
  const source = preparedBlob;
  const gen = photoGen;
  const buildId = ++arBuildGen;
  const runRoom = roomGen;
  const waiting = maybe("de-ar-waiting");
  const stage = maybe("ar-stage");
  if (stage === null) return;
  if (waiting !== null) waiting.hidden = true;
  stage.hidden = false;
  stage.innerHTML =
    '<p class="ar-waiting">Building the 3D preview — about 5 seconds…</p>';
  const stale = (): boolean =>
    buildId !== arBuildGen ||
    runRoom !== roomGen ||
    gen !== photoGen ||
    preparedBlob !== source ||
    !stage.isConnected;
  try {
    const { buildArModels, estimateDims } = await loadArTooling();
    if (stale()) return;
    const arImg = await loadImageFile(
      blobToFile(source, "ar-source.jpg", "image/jpeg"),
    );
    if (stale()) return;
    // The signature is taken with the size it builds at: a size typed during
    // the build makes the follow-up build's models current, not these.
    const sig = modelSig();
    const { widthIn, heightIn, depthIn } = readDims();
    const dims = estimateDims(arImg, widthIn, heightIn, depthIn);
    const models = await buildArModels(arImg, dims.w, dims.h, dims.d);
    if (stale()) return;
    previewModels =
      sig === null ? null : { sig, glb: models.glb, usdz: models.usdz };
    showArViewer(
      URL.createObjectURL(models.glb),
      URL.createObjectURL(models.usdz),
    );
  } catch (err) {
    if (stale()) return;
    previewModels = null;
    stage.innerHTML =
      '<p class="ar-waiting">The 3D preview didn\u2019t build — you can still save without it.</p>';
    reportError("studio.model_preview", err);
  }
}

/** The viewer's model URLs, freed when the next build replaces them. */
let viewerUrls: string[] = [];

/** Inline AR viewer for checking the wall preview before publishing. */
function showArViewer(glbUrl: string, usdzUrl: string): void {
  const stage = maybe("ar-stage");
  if (stage === null) {
    URL.revokeObjectURL(glbUrl);
    URL.revokeObjectURL(usdzUrl);
    return;
  }
  const vGen = ++viewerGen;
  const runRoom = roomGen;
  void loadModelViewer()
    .then(() => {
      if (
        vGen !== viewerGen ||
        runRoom !== roomGen ||
        !document.contains(stage)
      ) {
        URL.revokeObjectURL(glbUrl);
        URL.revokeObjectURL(usdzUrl);
        return;
      }
      for (const url of viewerUrls) URL.revokeObjectURL(url);
      viewerUrls = [glbUrl, usdzUrl];
      const title = $("de-title").value.trim();
      const alt = $("de-alt").value.trim();
      // Typed through HTMLElementTagNameMap in client-globals.d.ts.
      const el = document.createElement("model-viewer");
      el.setAttribute("src", glbUrl);
      el.setAttribute("ios-src", usdzUrl);
      el.setAttribute("ar", "");
      el.setAttribute("ar-modes", arModes(navigator.userAgent));
      el.setAttribute("ar-scale", "fixed");
      el.setAttribute("ar-placement", "wall");
      el.setAttribute("camera-controls", "");
      // Vertical swipes scroll the page, and horizontal drags rotate the
      // model. Otherwise phones capture the scroll.
      el.setAttribute("touch-action", "pan-y");
      el.setAttribute("alt", alt === "" ? title : alt);
      el.style.width = "100%";
      el.style.height = "20rem";
      el.style.borderRadius = "1rem";
      // The buyer page's button, so her check matches what buyers get.
      const arButton = document.createElement("button");
      arButton.slot = "ar-button";
      arButton.type = "button";
      arButton.className = "ar-button";
      arButton.textContent = "View on your wall";
      el.appendChild(arButton);
      stage.replaceChildren(el);
      wireWallAr(
        el,
        arButton,
        glbUrl,
        {
          move: "Move your phone slowly",
          stuck: "Point at the floor for a moment",
          aim: "Point at the wall",
          tap: "Tap to hang it here",
          hint: "Point at a switch or outlet on the wall",
          close: "Close",
        },
        () => setStatus("The wall view didn\u2019t open. Try again.", true),
        () => (arButton.textContent = "Try again with fallback"),
      );
    })
    .catch(() => {
      URL.revokeObjectURL(glbUrl);
      URL.revokeObjectURL(usdzUrl);
      if (vGen !== viewerGen || runRoom !== roomGen || !stage.isConnected)
        return;
      stage.innerHTML =
        '<p class="ar-waiting">The 3D preview didn\u2019t build — you can still save without it.</p>';
    });
}

function buzz(): void {
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(10);
  } catch {
    // ignore
  }
}

/** True once a save is heading back to the studio, so the button stays in
 * its saving state until the page changes. */
let leaving = false;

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
  const save = beginSave();
  if (details.preparing()) {
    setStatus("Wait for the extra photos to finish, then try again.", true);
    return;
  }
  // Don't accept edits that the in-flight commit cannot include. Leave
  // the busy button focusable and restore only previously enabled fields.
  const controls = document.querySelectorAll(
    "#main :is(input,textarea,button,select):enabled",
  );
  for (const control of controls)
    if (control !== btn) control.setAttribute("disabled", "");
  const idle = btn.textContent ?? "";
  btn.dataset.busy = "";
  btn.dataset.idleLabel = idle;
  btn.setAttribute("aria-busy", "true");
  btn.textContent = label;
  try {
    if ((await photoSettled()) && btn.isConnected) await run(save);
  } finally {
    // A successful save in a second tab may have cleared this room's
    // backup while we waited for the response.
    if (!leaving && btn.isConnected) saveBackup();
    if (!leaving || !btn.isConnected) {
      for (const control of controls) control.removeAttribute("disabled");
      delete btn.dataset.busy;
      delete btn.dataset.idleLabel;
      btn.removeAttribute("aria-busy");
      btn.textContent = idle;
    }
  }
}

/** A response can arrive after an Astro swap, even after reopening the
 * same painting. Only discard the exact snapshot that was submitted. */
function beginSave() {
  const main = $("main");
  let backup = saveBackup();
  return {
    get active() {
      return main.isConnected;
    },
    remember(upload: PendingUpload) {
      // A retry that stops before the commit must leave its backup intact.
      if (!main.isConnected)
        throw new DOMException("The painting room closed.", "AbortError");
      pendingUpload = upload;
      backup = saveBackup();
    },
    status(message: string, error = false) {
      if (main.isConnected) setStatus(message, error);
    },
    finish(flash: string) {
      if (backup) {
        const { key, raw } = backup;
        try {
          if (sessionStorage.getItem(key) === raw)
            sessionStorage.removeItem(key);
          if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
        } catch {
          // Storage can be blocked.
        }
      }
      if (!main.isConnected) return;
      pendingUpload = null;
      leaving = true;
      window.clearTimeout(autosaveTimer);
      autosaveTimer = 0;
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
type PaintingSave = ReturnType<typeof beginSave>;

/** The "On publish, also email my list" box. */
let emailEdited = false;
let dateEdited = false;

function alertChoice(latest = ""): AlertChoice {
  return emailEdited
    ? { email: maybe("de-notify-email")?.checked ?? false }
    : parseAlerts(latest);
}

const announcementNote =
  " Your list will be emailed once the painting is live.";

/** Keep the draft's privacy and future email choice clear after saving. */
function draftSaved(title: string, date: string, choice: AlertChoice): string {
  const when = date
    ? `goes live ${date}`
    : "stays private until you publish it";
  return `Draft "${title}" saved — ${when}.${choice.email ? announcementNote : ""}`;
}

function validSchedule(date: string): boolean {
  const field = maybe("de-publish-on");
  if (
    field?.validity.badInput ||
    (field?.value && !normalizePublishOn(field.value)) ||
    isPublishDue(date, todayKey())
  ) {
    setStatus(scheduleHint, true);
    return false;
  }
  return true;
}

/** Starts translating her words for the other-language pages while the
 * save gets ready. Never fails: no translation just means the dashboard
 * catches up later. */
function startTranslation(
  path: string,
  fields: { title: string; description: string; alt: string; medium: string },
): Promise<{ path: string; blob: string } | null> {
  return translationFor("painting", path, {
    title: fields.title,
    // The words the saved file will hold, so the hash matches the build's.
    description:
      fields.description.trim() === ""
        ? DEFAULT_DESCRIPTION
        : fields.description.trim(),
    alt: fields.alt,
    medium: fields.medium,
  }).catch(() => null);
}

/** Waits for the translation, saying so while it's still going. */
async function finishTranslation(
  save: PaintingSave,
  translating: Promise<{ path: string; blob: string } | null>,
): Promise<{ path: string; blob: string } | null> {
  let done = false;
  void translating.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 0));
  if (!done)
    save.status(
      `Translating ${languagesLabel(SITE_LANGUAGES.length)} for buyers abroad…`,
    );
  return await translating;
}

interface FieldSet {
  title: string;
  price: number;
  alt: string;
  description: string;
  medium: string;
  widthIn: number | null;
  heightIn: number | null;
  depthIn: number | null;
  sold: boolean;
  /** Scheduled go-live ("YYYY-MM-DD", "" when none). */
  publishOn: string;
}

function readFields(): FieldSet | null {
  const title = $("de-title").value.trim();
  const price = Number($("de-price").value);
  // At least a cent: the price is saved to two decimals, and $0.00 fails
  // the content schema and the build.
  if (
    title === "" ||
    !(Number.isFinite(price) && Math.round(price * 100) >= 1)
  ) {
    setStatus("Title and a valid price are required.", true);
    return null;
  }
  // Number inputs also report "" during an incomplete entry such as "-".
  // Only an intentionally blank field should remove a saved measurement.
  for (const id of ["de-w", "de-h", "de-d"] as const) {
    const input = $(id);
    if (
      input.validity.badInput ||
      (input.value !== "" && measurement(input.value) === null)
    ) {
      setStatus("Enter a positive measurement or leave it blank.", true);
      input.focus();
      return null;
    }
  }
  return {
    title,
    price,
    alt: $("de-alt").value.trim(),
    description: $("de-desc").value.trim(),
    medium: $("de-medium").value.trim(),
    ...readDims(),
    sold: $("de-sold").checked,
    publishOn: normalizePublishOn(maybe("de-publish-on")?.value ?? ""),
  };
}

/** Whether she changed a field in this room. The form is filled from the
 * last build, which can be older than git (a save of hers just before, a
 * sale, a reorder): a field she didn't touch must keep git's value, or a
 * save would quietly undo those. Restored autosave text counts as hers. */
function edited(id: string): boolean {
  const el = document.getElementById(id);
  if (el instanceof HTMLInputElement && el.type === "checkbox")
    return el.checked !== el.defaultChecked;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    return el.value !== el.defaultValue;
  return true;
}

/** The fields to save: hers where she changed them, git's latest copy
 * everywhere else. */
function mergedFields(
  fresh: ParsedPainting,
  fields: FieldSet,
): Pick<
  PaintingEdits,
  | "title"
  | "price"
  | "alt"
  | "description"
  | "widthIn"
  | "heightIn"
  | "depthIn"
  | "medium"
  | "sold"
> & { publishOn: string } {
  const dim = (id: string, mine: number | null, git: string): string =>
    edited(id) ? (mine === null ? "" : String(mine)) : git;
  return {
    title: edited("de-title") ? fields.title : fresh.title,
    price: edited("de-price") ? fields.price.toFixed(2) : fresh.price,
    alt: edited("de-alt") ? fields.alt : fresh.alt,
    description: edited("de-desc") ? fields.description : fresh.description,
    widthIn: dim("de-w", fields.widthIn, fresh.widthIn),
    heightIn: dim("de-h", fields.heightIn, fresh.heightIn),
    depthIn: dim("de-d", fields.depthIn, fresh.depthIn),
    medium: edited("de-medium") ? fields.medium : fresh.medium,
    sold: edited("de-sold") ? fields.sold : fresh.sold,
    publishOn: dateEdited ? fields.publishOn : fresh.publishOn,
  };
}

/** Autosaves form input so it survives a refresh or crash. Photos aren't
 * included. Cleared on save or delete. */
let autosaveTimer = 0;

/** Debounces model rebuilds for dimension typing, so "20" builds once.
 * Photo and rotation changes rebuild immediately. */
let arBuildTimer = 0;

function scheduleArBuild(reshape: boolean): void {
  const runRoom = roomGen;
  // Typing the depth mustn't cancel a pending width or height change.
  refixPending ||= reshape;
  window.clearTimeout(arBuildTimer);
  arBuildTimer = window.setTimeout(() => {
    if (runRoom !== roomGen) return;
    if (refixPending) void preparePhoto();
    else if (preparedBlob !== null) void autoBuildAr();
  }, 900);
}

function autosaveKey(mode: string, slug: string, mdPath: string): string {
  return `studio-autosave-v1|${mode}|${slug}|${mdPath}`;
}

function roomKey(): string | null {
  const main = document.getElementById("main");
  if (main === null) return null;
  const mode = studioMode(main);
  if (mode === null) return null;
  return autosaveKey(mode, main.dataset.slug ?? "", main.dataset.mdPath ?? "");
}

const backupIds = {
  title: "de-title",
  price: "de-price",
  medium: "de-medium",
  alt: "de-alt",
  desc: "de-desc",
  w: "de-w",
  h: "de-h",
  d: "de-d",
  publishOn: "de-publish-on",
} as const;

let originals: RoomBackup["original"];

const editFields = [
  ["title", "title", "Title"],
  ["price", "price", "Price"],
  ["medium", "medium", "Medium"],
  ["alt", "alt", "Alt text"],
  ["desc", "description", "Description"],
  ["w", "widthIn", "Width"],
  ["h", "heightIn", "Height"],
  ["d", "depthIn", "Depth"],
  ["publishOn", "publishOn", "Publish date"],
] as const;

/** The file may be newer than the deployed editor. Refresh the values and
 * their baselines together so a later save still recognises untouched fields.
 * Restored changes and typing while the file loaded stay hers. */
function refreshSavedFields(fresh: ParsedPainting): void {
  for (const [field, key] of editFields) {
    const id = backupIds[field];
    const input = maybe(id);
    if (
      !input ||
      input.validity.badInput ||
      (field === "publishOn" ? dateEdited : edited(id))
    )
      continue;
    const raw = fresh[key];
    const value =
      input.type === "number" && raw !== "" ? String(Number(raw)) : raw;
    if (input.value === value) continue;
    input.defaultValue = value;
    input.value = value;
  }
  if (!edited("de-sold")) {
    const sold = $("de-sold");
    sold.defaultChecked = fresh.sold;
    sold.checked = fresh.sold;
  }
  const email = maybe("de-notify-email");
  if (email && !emailEdited)
    email.checked = parseAlerts(fresh.alertOnPublish).email;
  refreshPreview();
}

/** A restored field can be older than both the page and the file loaded
 * on entry. Only ask about a field edited in both copies. */
function confirmOverwrites(
  fresh: ParsedPainting,
  mine: ReturnType<typeof mergedFields>,
): boolean {
  const changes: string[] = [];
  for (const [field, key, label] of editFields) {
    const input = maybe(backupIds[field]);
    if (!input || mine[key] === fresh[key]) continue;
    const normalize = (s: string) =>
      input.type === "number" && s !== "" ? String(Number(s)) : s.trim();
    const saved = normalize(fresh[key]);
    if (
      saved === normalize(originals?.[field] ?? input.defaultValue) ||
      saved === normalize(mine[key])
    )
      continue;
    changes.push(
      field === "price"
        ? `Price (${formatPriceCAD(Math.round(Number(saved) * 100))} saved, ${formatPriceCAD(Math.round(Number(mine.price) * 100))} here)`
        : label,
    );
  }
  return (
    !changes.length ||
    window.confirm(
      `These details were also changed elsewhere.\n\n${changes.join("\n")}\n\nReplace them with the values in this tab? Cancel keeps your edits here without saving.`,
    )
  );
}

function scheduleAutosave(): void {
  window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(saveBackup, 800);
}

function saveBackup(): { key: string; raw: string } | undefined {
  let backup;
  window.clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  try {
    const key = roomKey();
    if (key === null || leaving) return;
    // A fresh build may bring a sale or a new size while she is writing.
    // Back up only what she changed, including an intentional blank.
    const snap: RoomBackup = { savedAt: Date.now() };
    const isNew = studioMode($("main")) === "draft";
    if (isNew && pendingUpload) snap.upload = pendingUpload;
    for (const field of backupTextFields) {
      const id = backupIds[field];
      const input = maybe(id);
      if (
        input &&
        (field === "publishOn" ? dateEdited : edited(id)) &&
        !input.validity.badInput
      ) {
        snap[field] = input.value;
        if (!isNew)
          (snap.original ??= {})[field] =
            originals?.[field] ?? input.defaultValue;
      }
    }
    if (edited("de-sold")) snap.sold = $("de-sold").checked;
    if (emailEdited) snap.email = alertChoice().email;
    // A tab keeps its own draft through a reload, even if another tab
    // saves the same painting. The shared copy is for crash recovery.
    const raw = JSON.stringify(snap);
    window.sessionStorage.setItem(key, raw);
    backup = { key, raw };
    window.localStorage.setItem(key, raw);
  } catch {
    // Storage is full or blocked. Saving still works.
  }
  return backup;
}

/** Restores this room's autosave when it differs from the file, then
 * refreshes the preview. Backups older than a day or without a timestamp
 * are discarded instead. */
function restoreAutosave(): void {
  originals = undefined;
  pendingUpload = null;
  sentPhoto = -1;
  let raw: string | null;
  let key: string | null;
  let shared = false;
  try {
    key = roomKey();
    if (key === null) return;
    raw = sessionStorage.getItem(key);
    if (raw === null) {
      raw = localStorage.getItem(key);
      shared = true;
    }
  } catch {
    return;
  }
  if (raw === null) return;
  const next = readBackup(raw, Date.now());
  if (next === null) {
    try {
      sessionStorage.removeItem(key);
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    } catch {
      // Storage is blocked, so there's nothing to clean up.
    }
    return;
  }
  // A new tab may be looking at a half-typed price from a room that's
  // still open. Only a reload in the same tab restores it automatically.
  if (
    shared &&
    Object.keys(next).length > 1 &&
    !window.confirm(
      "There are unsaved changes from another tab or an earlier visit. Restore them here?",
    )
  )
    return;
  if (studioMode($("main")) === "draft") {
    pendingUpload = next.upload ?? null;
    // Migrate a pending save from a tab open before upload IDs moved
    // into the backup. Never pair another tab's text with this tab's ID.
    if (!shared && !pendingUpload) {
      try {
        pendingUpload = readUpload(
          JSON.parse(sessionStorage.getItem("studio-pending-upload") ?? "null"),
        );
        if (pendingUpload) {
          sessionStorage.setItem(
            key,
            JSON.stringify({ ...next, upload: pendingUpload }),
          );
          sessionStorage.removeItem("studio-pending-upload");
        }
      } catch {
        // Storage may be blocked. The current room can still retry.
      }
    }
  }
  originals = next.original;
  for (const field of backupTextFields) {
    const value = next[field];
    const input = maybe(backupIds[field]);
    if (input && value !== undefined) input.value = value;
  }
  dateEdited = next.publishOn !== undefined;
  if (next.sold !== undefined) $("de-sold").checked = next.sold;
  const email = maybe("de-notify-email");
  if (email !== null && next.email !== undefined) {
    email.checked = next.email;
    emailEdited = true;
  }
  refreshPreview();
}

/** Model blobs for the current photo and dimensions. Builds them only when
 * the preview doesn't already have matching ones. */
async function modelBlobs(
  save: PaintingSave,
  /** The size the saved file will carry, when it isn't the form's own
   * (fields she didn't touch keep git's newer values). */
  size: Dims,
): Promise<{ glb: Blob; usdz: Blob } | null> {
  const typed = readDims();
  const same =
    size.widthIn === typed.widthIn &&
    size.heightIn === typed.heightIn &&
    size.depthIn === typed.depthIn;
  const want = modelSig();
  if (
    same &&
    want !== null &&
    previewModels !== null &&
    previewModels.sig === want
  ) {
    return { glb: previewModels.glb, usdz: previewModels.usdz };
  }
  if (preparedBlob === null) return null;
  const source = preparedBlob;
  save.status("Building wall preview… (about 5 seconds)");
  try {
    const { buildArModels, estimateDims } = await loadArTooling();
    const arImg = await loadImageFile(
      blobToFile(source, "ar-source.jpg", "image/jpeg"),
    );
    const dims = estimateDims(arImg, size.widthIn, size.heightIn, size.depthIn);
    const models = await buildArModels(arImg, dims.w, dims.h, dims.d);
    if (save.active && same && want !== null && modelSig() === want)
      previewModels = { sig: want, ...models };
    return { glb: models.glb, usdz: models.usdz };
  } catch (err) {
    reportError("studio.model_build", err);
    save.status("Wall preview build failed — saving without it.", true);
    return null;
  }
}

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

// Remember the destination before sending any bytes. A lost response must
// never lead to allocating a second filename for the same upload.
let sentPhoto = -1;
let pendingUpload: PendingUpload | null = null;

/** Retry the same destination even after a rename. Never create a second
 * listing or announce the same painting again to apply a correction. */
async function recoverUpload(
  save: PaintingSave,
  upload: PendingUpload,
  fields: FieldSet,
  draft: boolean,
): Promise<boolean> {
  const mdPath = `src/content/paintings/${upload.slug}.md`;
  const content = await api.getPaintingFile(mdPath);
  if (!save.active) return true;
  if (content === null) return false;
  const existing = parsePainting(content);
  if (existing?.uploadId !== upload.id) {
    pendingUpload = null;
    throw new Error(
      "Another painting already uses that file. Check the collection before trying again.",
    );
  }
  if (
    existing.trash ||
    (upload.content && content !== upload.content && content !== upload.before)
  )
    throw new Error(
      "Your earlier save went through, but the painting has changed since then. Check the collection. Your edits are still here.",
    );
  if (existing.draft !== draft)
    throw new Error(
      existing.draft
        ? "Your draft was saved. Choose Save draft to keep these changes, then publish from the collection."
        : "This painting was already published. Choose Publish to update it, or unpublish it from the collection.",
    );
  const choice = alertChoice();
  const replacePhoto = preparedBlob !== null && sentPhoto !== photoGen;
  const extra = details.forRetry(existing.detailPhotos ?? [], sentPhoto !== -1);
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
async function saveNew(save: PaintingSave, draft: boolean): Promise<void> {
  const fields = readFields();
  if (fields === null) return;
  const retry = pendingUpload;
  if (retry) {
    try {
      if (await recoverUpload(save, retry, fields, draft)) return;
    } catch (err) {
      save.status(errorMessage(err), true);
      return;
    }
  }
  if (draft && !validSchedule(fields.publishOn)) return;
  if (preparedBlob === null) {
    save.status("Choose a photo first.", true);
    return;
  }
  const photo = preparedBlob;
  const listing = await checkedFiles(save, fields.title);
  if (!save.active || listing === null) return;
  const choice = alertChoice();
  if (!draft && !confirmPublish(fields.title, choice.email)) return;
  const practiceMode = await useOverlayMode();
  if (!save.active) return;
  if (practiceMode) {
    const slug = slugifyTitle(fields.title);
    const practice: PracticePainting = {
      slug,
      title: fields.title,
      price: Math.round(fields.price * 100) / 100,
      sold: fields.sold,
      alt: fields.alt,
      description: fields.description,
      widthIn: fields.widthIn === null ? "" : String(fields.widthIn),
      heightIn: fields.heightIn === null ? "" : String(fields.heightIn),
      depthIn: fields.depthIn === null ? "" : String(fields.depthIn),
      medium: fields.medium,
      draft,
      publishOn: draft ? fields.publishOn : "",
    };
    practiceUpsert(practice);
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
    const extra = details.changes();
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
    const models = await modelBlobs(save, fields);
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
    const sent = { ...upload, content };
    save.remember(sent);
    sentPhoto = photoGen;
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

/** On rename, adds the old slug to slugHistory so old links still work. */
function renamedHistory(
  base: ParsedPainting,
  oldSlug: string,
  title: string,
): string | undefined {
  const next = slugifyTitle(title);
  if (next === "" || next === oldSlug) return undefined;
  return appendSlugHistory(base.slugHistory, oldSlug);
}

type EditBaseResult =
  | { ok: true; content: string; parsed: ParsedPainting }
  | { ok: false; err: unknown };

/** Base file for the edit room: repo content, or error details when
 * unavailable. */
async function loadEditBaseResult(mdPath: string): Promise<EditBaseResult> {
  try {
    const content = await api.getPaintingFile(mdPath);
    if (content === null) return { ok: false, err: null };
    const parsed = parsePainting(content);
    return parsed === null
      ? { ok: false, err: null }
      : { ok: true, content, parsed };
  } catch (err: unknown) {
    return { ok: false, err };
  }
}

function practiceFromInputs(slug: string, draft: boolean): PracticePainting {
  const fields = readFields() ?? {
    title: "",
    price: 0,
    alt: "",
    description: "",
    medium: "",
    widthIn: null,
    heightIn: null,
    depthIn: null,
    sold: false,
    publishOn: "",
  };
  return {
    slug,
    title: fields.title,
    price: fields.price,
    sold: fields.sold,
    alt: fields.alt,
    description: fields.description,
    widthIn: fields.widthIn === null ? "" : String(fields.widthIn),
    heightIn: fields.heightIn === null ? "" : String(fields.heightIn),
    depthIn: fields.depthIn === null ? "" : String(fields.depthIn),
    medium: fields.medium,
    draft,
    publishOn: draft ? fields.publishOn : "",
  };
}

const retryPreview =
  "The wall preview is hidden. Open the painting and save again to retry.";

/** A resize must never expose the last model at its old size. Save the
 * measurements even if the photo, tools or exporter are unavailable. */
async function buildEditedFiles(
  save: PaintingSave,
  mdPath: string,
  base: { content: string; parsed: ParsedPainting },
  edits: PaintingEdits,
): Promise<{
  files: Array<{ path: string; blob: Blob | string }>;
  note: string | null;
}> {
  const action = modelUpdate(base.parsed, edits);
  // Keep both references absent unless this size already has matching
  // models or we successfully generate a new pair below.
  let fields =
    action === "keep" ? edits : { ...edits, modelGlb: "", modelUsdz: "" };
  let models: Array<{ path: string; blob: Blob }> = [];
  let note: string | null = null;
  if (action === "rebuild") {
    try {
      const tools = await loadArTooling();
      const result = await tools.rebuildForDimFix(
        api.getPhoto,
        mdPath,
        base.parsed,
        edits,
        () =>
          save.status("Rebuilding wall preview… (true size, about 5 seconds)"),
      );
      if (result.note !== null) throw new Error(result.note);
      fields = result.edits;
      models = result.files;
    } catch (err) {
      // Loading the tools can fail before the model builder even starts.
      reportError("studio.model_rebuild", err, { mdPath });
      note = retryPreview;
    }
  }
  return {
    files: [
      { path: mdPath, blob: patchPainting(base.content, fields) },
      ...models,
    ],
    note,
  };
}

/** An upload found after a lost response is an edit too. Use the same
 * photo, translation, model and exact-file checks in both rooms. */
async function commitEdits(
  save: PaintingSave,
  mdPath: string,
  base: { content: string; parsed: ParsedPainting },
  edits: PaintingEdits,
  extra: ReturnType<typeof details.changes>,
  replacePhoto: boolean,
  retry?: PendingUpload,
): Promise<string | null> {
  let previewNote: string | null = null;
  const translating = startTranslation(mdPath, edits);
  const imageFile =
    base.parsed.image === "" ? `${stemOf(mdPath)}.jpg` : base.parsed.image;
  const files: Array<{ path: string; blob: Blob | string }> = [];
  if (replacePhoto && preparedBlob !== null) {
    // New photo: build its models and commit everything together.
    const photo = preparedBlob;
    const models = await modelBlobs(save, {
      widthIn: measurement(edits.widthIn),
      heightIn: measurement(edits.heightIn),
      depthIn: measurement(edits.depthIn),
    });
    // Named after the painting's file, which never changes, not its
    // title: after a rename, a new painting with the old title would
    // otherwise overwrite these.
    const stem = stemOf(mdPath);
    const glbRef =
      base.parsed.modelGlb !== ""
        ? base.parsed.modelGlb
        : `/models/${stem}.glb`;
    const usdzRef =
      base.parsed.modelUsdz !== ""
        ? base.parsed.modelUsdz
        : `/models/${stem}.usdz`;
    files.push(
      {
        path: mdPath,
        blob: patchPainting(base.content, {
          ...edits,
          photoVersion: crypto.randomUUID(),
          modelGlb: models === null ? "" : glbRef,
          modelUsdz: models === null ? "" : usdzRef,
        }),
      },
      { path: `src/content/paintings/${imageFile}`, blob: photo },
    );
    if (models === null && edits.widthIn && edits.heightIn)
      previewNote = retryPreview;
    if (models !== null) {
      const stem = (ref: string): string => ref.replace(/^\/models\//, "");
      files.push(
        { path: `public/models/${stem(glbRef)}`, blob: models.glb },
        { path: `public/models/${stem(usdzRef)}`, blob: models.usdz },
      );
    }
  } else {
    const rebuilt = await buildEditedFiles(save, mdPath, base, edits);
    files.push(...rebuilt.files);
    previewNote = rebuilt.note;
  }
  const translation = await finishTranslation(save, translating);
  if (translation !== null) files.push(translation);
  if (retry) {
    const md = files.find((file) => file.path === mdPath)?.blob;
    if (typeof md !== "string") throw new Error("Missing painting details.");
    save.remember({ ...retry, content: md, before: base.content });
  }
  await api.commitFiles(
    `Edit painting: ${edits.title}`,
    [...files, ...extra.files],
    extra.deletes,
    { [mdPath]: base.content },
  );
  return previewNote;
}

/** Saves the open painting. A new photo replaces the file in place, so
 * links keep working. */
async function saveEdit(
  save: PaintingSave,
  slug: string,
  mdPath: string,
  baseRes: EditBaseResult,
  draft: boolean,
): Promise<void> {
  const practiceMode = await useOverlayMode();
  if (!save.active) return;
  const fields = readFields();
  if (fields === null) return;
  if (practiceMode || !baseRes.ok) {
    if (draft && !validSchedule(fields.publishOn)) return;
    if (baseRes.ok && baseRes.parsed.trash) {
      save.status(
        "This painting is in Trash. Restore it from the collection to make changes.",
      );
      for (const id of ["de-save", "de-visibility", "de-del"] as const) {
        const control = maybeButton(id);
        if (control) control.hidden = true;
      }
    }
    if (!baseRes.ok && !practiceMode) {
      save.status(
        baseRes.err !== null
          ? errorMessage(baseRes.err)
          : "Couldn't load this painting's file.",
        true,
      );
      return;
    }
    practiceUpsert({
      ...practiceFromInputs(slug, draft),
      title: fields.title,
      price: fields.price,
    });
    save.finish(
      `Saved "${fields.title}" in this tab's practice list — publish it on the live site.`,
    );
    return;
  }
  save.status(draft ? "Saving draft…" : "Saving… (live in a few minutes)");
  try {
    // The latest copy in git, not the one from when the room opened: a sale
    // or another save may have landed since.
    const latest = await loadEditBaseResult(mdPath);
    if (!save.active) return;
    if (!latest.ok) {
      if (latest.err !== null) throw latest.err;
      throw new Error("Couldn't load the latest copy of this painting");
    }
    const base = { content: latest.content, parsed: latest.parsed };
    if (base.parsed.trash)
      throw new Error("This painting is in Trash. Restore it before editing.");
    if (
      photoReplaced &&
      (base.parsed.image !== baseRes.parsed.image ||
        base.parsed.uploadId !== baseRes.parsed.uploadId ||
        base.parsed.photoVersion !== baseRes.parsed.photoVersion)
    )
      throw new Error(
        "The saved photo has changed. Your changes weren’t saved. Reopen the painting to check the new photo before editing it.",
      );
    const choice = alertChoice(base.parsed.alertOnPublish);
    const merged = mergedFields(base.parsed, fields);
    if (draft !== base.parsed.draft)
      throw new Error(
        "This painting's publishing status changed. Reload it before saving.",
      );
    if (draft && !validSchedule(merged.publishOn)) return;
    if (!confirmOverwrites(base.parsed, merged)) return;
    const extra = details.changes(base.parsed.detailPhotos);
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
      photoReplaced,
    );
    const saved = draft
      ? draftSaved(merged.title, merged.publishOn, choice)
      : `Saved "${merged.title}" — live in a few minutes.`;
    save.finish(previewNote === null ? saved : `${saved} ${previewNote}`);
  } catch (err) {
    save.status(errorMessage(err), true);
  }
}

/** Wires delete behind a confirmation modal. The confirm button stays
 * disabled for 3.5 seconds so the warning gets read. */
function wireDelete(
  btnId: string,
  getTitle: () => string,
  doDelete: () => Promise<void>,
): void {
  // The id is a parameter, not a literal, so narrow by element type.
  const btn = maybeButton(btnId);
  const overlay = maybe("de-confirm");
  const body = maybe("de-confirm-body");
  const no = maybe("de-confirm-no");
  const yes = maybe("de-confirm-yes");
  if (btn === null || overlay === null || no === null || yes === null) return;
  let timer: number | null = null;

  const close = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    overlay.hidden = true;
    btn.focus();
  };
  const open = () => {
    if (body !== null) {
      body.textContent =
        `This removes "${getTitle()}" from the site. ` +
        `Anything in trash restores in one tap, for 30 days.`;
    }
    overlay.hidden = false;
    yes.disabled = true;
    // Compare against a deadline so a throttled tab still enables on time.
    const end = Date.now() + 3500;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      if (left <= 0) {
        if (timer !== null) window.clearInterval(timer);
        timer = null;
        yes.disabled = false;
        yes.textContent = "Move to trash";
        return;
      }
      yes.textContent = `Move to trash (${Math.max(1, Math.floor(left / 1000))})`;
    };
    tick();
    timer = window.setInterval(tick, 250);
    no.focus();
  };

  btn.addEventListener("click", open);
  no.addEventListener("click", close);
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    // Trap Tab between the modal's two buttons.
    if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === no ? yes : no).focus();
    }
  });
  yes.addEventListener("click", () => {
    if (yes.disabled) return;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    overlay.hidden = true;
    btn.disabled = true;
    setStatus(`Moving "${getTitle()}" to trash…`);
    void doDelete().catch((err: unknown) => {
      btn.disabled = false;
      if (btn.isConnected) setStatus(errorMessage(err), true);
    });
  });
}

/** Sets a field as if she typed it, so the preview and autosave follow. */
function fillField(id: "de-title" | "de-desc" | "de-alt", value: string): void {
  const el = $(id);
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The photo the helper looks at: a new upload, else the saved one. */
async function suggestPhoto(): Promise<Blob | null> {
  if (preparedBlob !== null) return preparedBlob;
  const img = document.querySelector<HTMLImageElement>("#photo-wrap img");
  if (img === null) return null;
  const src = img.currentSrc !== "" ? img.currentSrc : img.src;
  if (src === "") return null;
  const res = await fetch(src);
  return res.ok ? await res.blob() : null;
}

// An idea belongs to one photo. Keep words she typed or edited herself.
let automaticAlt = false;
function clearSuggestions(replacing: boolean): void {
  const out = maybe("de-suggest-out");
  if (out) out.hidden = true;
  const status = maybe("de-suggest-status");
  if (status) status.textContent = "";
  if (replacing && automaticAlt) fillField("de-alt", "");
}

/** Writing helper: title, description, and alt text ideas from the photo.
 * Shown only when the server has its key. Nothing is filled in until she
 * taps an idea, except alt text when that field is still empty. */
function initSuggest(runRoom: number): void {
  const box = maybe("de-suggest");
  if (box === null) return;
  automaticAlt = false;
  $("de-alt").addEventListener("input", () => (automaticAlt = false));
  void api.suggestEnabled().then((on) => {
    if (runRoom !== roomGen || !box.isConnected) return;
    box.hidden = !on;
  });
  const go = $("de-suggest-go");
  const say = (msg: string): void => {
    const status = maybe("de-suggest-status");
    if (status !== null) status.textContent = msg;
  };
  go.addEventListener("click", () => {
    void (async () => {
      if (!(await photoSettled())) return;
      const gen = uploadGen;
      const current = () =>
        runRoom === roomGen &&
        gen === uploadGen &&
        box.isConnected &&
        !document.querySelector(".studio-toolbar [data-busy]");
      const photo = await suggestPhoto().catch(() => null);
      if (!current() || go.disabled) return;
      if (photo === null) {
        say("Add a photo first — the helper works from the picture.");
        return;
      }
      go.disabled = true;
      go.dataset.busy = "";
      go.setAttribute("aria-busy", "true");
      const idle = go.textContent;
      go.textContent = "Looking at the painting…";
      say("This takes about 15 seconds.");
      try {
        const { widthIn, heightIn } = readDims();
        const ideas = await api.suggest({
          image: await smallJpegDataUrl(photo),
          title: $("de-title").value.trim(),
          medium: $("de-medium").value.trim(),
          widthIn,
          heightIn,
          notes: $("de-suggest-notes").value.trim(),
        });
        if (!current()) return;
        const titles = $("de-suggest-titles");
        titles.replaceChildren(
          ...ideas.titles.map((title) => {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.textContent = title;
            chip.setAttribute("aria-pressed", "false");
            chip.addEventListener("click", () => {
              fillField("de-title", title);
              for (const other of titles.querySelectorAll("button"))
                other.setAttribute("aria-pressed", String(other === chip));
            });
            return chip;
          }),
        );
        $("de-suggest-desc").textContent = ideas.description;
        $("de-suggest-out").hidden = false;
        const altFilled = $("de-alt").value.trim() === "" && ideas.alt !== "";
        if (altFilled) {
          fillField("de-alt", ideas.alt);
          automaticAlt = true;
        }
        say(
          altFilled
            ? "Here are some ideas. The alt text is filled in too."
            : "Here are some ideas. Tap again for different ones.",
        );
      } catch (err) {
        if (current()) say(errorMessage(err));
      } finally {
        if (runRoom === roomGen && go.isConnected) {
          go.disabled = false;
          delete go.dataset.busy;
          go.removeAttribute("aria-busy");
          go.textContent = idle;
        }
      }
    })();
  });
  $("de-suggest-use-desc").addEventListener("click", () => {
    fillField("de-desc", $("de-suggest-desc").textContent ?? "");
    say("Description added — change any words you like.");
  });
}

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
  // Reset room state, since View Transitions can revisit or switch rooms.
  const runRoom = ++roomGen;
  details = editDetails((msg) => setStatus(msg, true));
  uploadGen += 1;
  arBuildGen += 1;
  viewerGen += 1;
  leaving = false;
  photoReady = null;
  photoError = "";
  refixPending = false;
  window.clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  window.clearTimeout(arBuildTimer);
  for (const url of viewerUrls) URL.revokeObjectURL(url);
  viewerUrls = [];
  loadedImage = null;
  preparedBlob = null;
  photoGen += 1;
  previewModels = null;
  photoReplaced = false;
  if (lastPreviewUrl !== null) URL.revokeObjectURL(lastPreviewUrl);
  lastPreviewUrl = null;
  rotation = 0;
  fix = null;
  shareDirty = false;

  refreshPreview();
  emailEdited = false;
  dateEdited = false;
  const schedule = maybe("de-publish-on");
  if (schedule) schedule.min = todayKey(new Date(Date.now() + 86_400_000));
  restoreAutosave();
  maybe("de-notify-email")?.addEventListener("change", () => {
    emailEdited = true;
    saveBackup();
  });
  initSuggest(runRoom);
  for (const id of [
    "de-title",
    "de-price",
    "de-medium",
    "de-alt",
    "de-desc",
    "de-sold",
    "de-publish-on",
  ]) {
    maybe(id)?.addEventListener("input", () => {
      if (id === "de-publish-on") dateEdited = true;
      refreshPreview();
      scheduleAutosave();
    });
  }
  for (const id of ["de-w", "de-h", "de-d"]) {
    $(id).addEventListener("input", () => {
      refreshPreview();
      scheduleAutosave();
      // A cropped photo takes its shape from her measurements.
      scheduleArBuild(fix !== null && id !== "de-d");
    });
  }

  const draftInput = maybe("de-photo");
  draftInput?.addEventListener("change", () => {
    const file = draftInput.files?.[0];
    if (file === undefined) return;
    void preparePhoto(file);
  });
  for (const deg of [90, 270] as const) {
    maybe(`de-rotate-${deg}`)?.addEventListener("click", () => {
      // Enumerate the quarter turns instead of casting, so a new rotation
      // step fails to compile here.
      const next = (rotation + deg) % 360;
      rotation = next === 0 ? 0 : next === 90 ? 90 : next === 180 ? 180 : 270;
      if (fix !== null) fix = { ...fix, quad: rotateQuad(fix.quad, deg) };
      if (loadedImage === null) return;
      void preparePhoto();
    });
  }

  if (mode === "draft") {
    initPhotoFix(() => Promise.resolve(null));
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
          saveNew(save, true),
        ),
    );
    maybe("de-publish")?.addEventListener(
      "click",
      () =>
        void whileBusy("de-publish", "Publishing…", (save) =>
          saveNew(save, false),
        ),
    );
    return;
  }

  // Edit room.
  const slug = main.dataset.slug ?? "";
  const mdPath = main.dataset.mdPath ?? "";
  const draft = (main.dataset.draft ?? "") === "1";
  const replaceBtn = maybe("de-replace");
  const replaceFile = maybe("de-replace-file");
  replaceBtn?.addEventListener("click", () => replaceFile?.click());
  replaceFile?.addEventListener("change", () => {
    const file = replaceFile.files?.[0];
    if (file === undefined) return;
    void preparePhoto(file);
  });

  // Wire the buttons now while the file loads. If it fails to load outside
  // dev practice, the buttons are disabled.
  const basePromise = loadEditBaseResult(mdPath);
  initPhotoFix(async () => {
    const res = await basePromise;
    if (!res.ok) return null;
    const image = res.parsed.image;
    return image === "" ? null : `src/content/paintings/${image}`;
  });
  void basePromise.then(async (baseRes) => {
    if (runRoom !== roomGen || !main.isConnected) return;
    if (baseRes.ok) {
      refreshSavedFields(baseRes.parsed);
      if (!(await refreshSavedPhoto(main, baseRes.parsed))) return;
      if (runRoom !== roomGen || !main.isConnected) return;
      // Keep sharing hidden until the caption and photo are both current.
      if (!baseRes.parsed.draft && !baseRes.parsed.trash) initShare();
      return;
    }
    const practice = await useOverlayMode();
    if (runRoom !== roomGen || !main.isConnected) return;
    if (practice) {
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
          saveEdit(save, slug, mdPath, baseRes, draft),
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
          basePromise.then(async (baseRes) => {
            const practiceMode = await useOverlayMode();
            if (!save.active) return;
            const fields = readFields();
            if (fields === null) return;
            if (practiceMode || !baseRes.ok) {
              if (!baseRes.ok && !practiceMode) {
                setStatus(
                  baseRes.err !== null
                    ? errorMessage(baseRes.err)
                    : "Couldn't load this painting's file.",
                  true,
                );
                return;
              }
              if (draft && !confirmPublish(fields.title, alertChoice().email))
                return;
              practiceUpsert({
                ...practiceFromInputs(slug, !draft),
                title: fields.title,
                publishOn: "",
              });
              save.finish(
                draft
                  ? `Published "${fields.title}" in this tab's practice list.`
                  : `Unpublished "${fields.title}" in this tab's practice list.`,
              );
              return;
            }
            if (photoReplaced || details.modified()) {
              setStatus(
                "Save the photo changes first, then publish or unpublish.",
                true,
              );
              return;
            }
            try {
              const latest = await loadEditBaseResult(mdPath);
              if (!save.active) return;
              if (!latest.ok) {
                if (latest.err !== null) throw latest.err;
                throw new Error(
                  "Couldn't load the latest copy of this painting",
                );
              }
              if (latest.parsed.trash || latest.parsed.draft !== draft)
                throw new Error(
                  "This painting is in Trash or its publishing status changed. Check the collection before trying again.",
                );
              const announce =
                draft && alertChoice(latest.parsed.alertOnPublish).email;
              const merged = mergedFields(latest.parsed, fields);
              if (!confirmOverwrites(latest.parsed, merged)) return;
              if (draft && !confirmPublish(merged.title, announce)) return;
              setStatus(draft ? "Publishing…" : "Unpublishing…");
              const previewNote = await patchFlipDraft(
                save,
                mdPath,
                { content: latest.content, parsed: latest.parsed },
                slug,
                !draft,
                fields,
                announce,
              );
              const alerts = announce ? announcementNote : "";
              const baseMsg = draft
                ? `Published "${fields.title}" — live in a few minutes.${alerts}`
                : `Unpublished "${fields.title}" — off the site in a few minutes.`;
              save.finish(
                previewNote === null ? baseMsg : `${baseMsg} ${previewNote}`,
              );
            } catch (err: unknown) {
              save.status(errorMessage(err), true);
            }
          }),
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
      const baseRes = await loadEditBaseResult(mdPath);
      if (!baseRes.ok) {
        if (baseRes.err !== null) throw baseRes.err;
        throw new Error("Couldn't load this painting's file.");
      }
      const parsed = parsePainting(baseRes.content) ?? baseRes.parsed;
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

/** Toggles the draft flag and saves the other fields as typed, updating
 * translations and dimension-matched AR models alongside. */
async function patchFlipDraft(
  save: PaintingSave,
  mdPath: string,
  base: { content: string; parsed: ParsedPainting },
  oldSlug: string,
  draft: boolean,
  fields: FieldSet,
  announce: boolean,
): Promise<string | null> {
  const merged = mergedFields(base.parsed, fields);
  const translating = startTranslation(mdPath, {
    ...fields,
    title: merged.title,
    description: merged.description,
    alt: merged.alt,
    medium: merged.medium,
  });
  const edits: PaintingEdits = {
    ...merged,
    draft,
    // Both actions end the old schedule. Unpublish must stay private.
    publishOn: "",
    alertOnPublish: "",
    // Publishing a draft dates it today, as a scheduled publish does, so
    // the homepage features it as her newest.
    ...(!draft && base.parsed.draft ? { dateAdded: todayKey() } : {}),
    slugHistory: renamedHistory(
      base.parsed,
      slugifyTitle(base.parsed.title) || oldSlug,
      merged.title,
    ),
  };
  const rebuilt = await buildEditedFiles(save, mdPath, base, edits);
  const files = rebuilt.files.map((f) =>
    f.path === mdPath && typeof f.blob === "string"
      ? { ...f, blob: markPublication(f.blob, announce) }
      : f,
  );
  const translation = await finishTranslation(save, translating);
  if (translation !== null) files.push(translation);
  await api.commitFiles(`Edit painting: ${merged.title}`, files, [], {
    [mdPath]: base.content,
  });
  return rebuilt.note;
}

// Flush typing before a swap replaces the form or the phone suspends us.
// An idle room mustn't overwrite another tab's more recent backup.
function flushBackup(): void {
  if (autosaveTimer) saveBackup();
}
document.addEventListener("astro:before-swap", flushBackup);
window.addEventListener("pagehide", flushBackup);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushBackup();
});

window.addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  leaving = false;
  for (const el of document.querySelectorAll<HTMLButtonElement>(
    ".studio-toolbar button[data-busy]",
  )) {
    const idle = el.dataset.idleLabel;
    delete el.dataset.busy;
    delete el.dataset.idleLabel;
    el.removeAttribute("aria-busy");
    if (idle !== undefined && idle !== "") el.textContent = idle;
  }
});

initStudio();
document.addEventListener("astro:page-load", initStudio);
