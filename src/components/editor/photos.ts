import { replacePhoto } from "../../lib/photo-source";
import type { MainPhoto } from "./photo-backup";
import { api } from "../../lib/api";
import { loadImageFile, prepareImage } from "../../lib/image";
import { isNoop, rotateQuad, type PhotoFix } from "../../lib/photo-fix";
import { openPhotoFix } from "../PhotoFix";
import type { ParsedPainting } from "../../lib/painting-edit";
import { createWallPreview } from "./wall-preview";
import { $, maybe } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { reportError } from "../../lib/report";
import { editorStatus as setStatus, useOverlayMode } from "../studio/common";
import { type Dims, readDims } from "./fields";

/** One instance per mounted room. A detached room cannot supply the next
 * painting's image, suggestion or model, even when its export resolves late. */
export function createPhotos(
  room: HTMLElement,
  clearSuggestions: (replacing: boolean) => void,
  clearShareStatus: () => void,
) {
  const wall = createWallPreview();
  const meta = $("de-photo-meta");
  const empty = maybe("de-photo-empty");
  const preparing = "Getting the photo ready…";
  let changed: (() => Promise<void>) | undefined;
  // Only a decoded original can replace the backup, even when a
  // close-up changes while the next file is still being read.
  let recoverable: { image: MainPhoto; gen: number } | undefined;
  let source: Blob | null = null;
  let loadedImage: HTMLImageElement | null = null;
  let preparedBlob: Blob | null = null;
  let lastPreviewUrl: string | null = null;
  let rotation: 0 | 90 | 180 | 270 = 0;
  /** Crop & adjust on the loaded photo, kept through rotations. */
  let fix: PhotoFix | null = null;
  let photoGen = 0;
  // Only a successful export can make the displayed replacement shareable.
  type ExportState =
    | { kind: "ready" }
    | { kind: "preparing"; done: Promise<void> }
    | { kind: "failed"; message: string };
  let photo: ExportState = { kind: "ready" };
  let refixPending = false;

  async function photoSettled(): Promise<boolean> {
    if (refixPending) void preparePhoto();
    while (photo.kind === "preparing") {
      setStatus(preparing);
      await photo.done;
      if (!room.isConnected) return false;
    }
    if (!room.isConnected) return false;
    if (photo.kind === "failed") {
      setStatus(photo.message, true);
      return false;
    }
    return true;
  }

  function preparePhoto(file?: File, recovered?: MainPhoto): Promise<void> {
    clearShareStatus();
    clearSuggestions(file !== undefined);
    cancelResize();
    refixPending = false;
    const gen = ++photoGen;
    wall.clear();
    if (file || recovered) {
      source = file ?? recovered?.source ?? null;
      loadedImage = null;
      rotation = recovered?.rotation ?? 0;
      fix = recovered?.fix ?? null;
    }
    // Neither the helper nor a failed replacement should use the last JPEG.
    preparedBlob = null;
    if (recovered) recoverable = { image: recovered, gen };
    meta.textContent = preparing;
    if (empty && !empty.hidden) {
      empty.textContent = preparing;
      meta.classList.add("sr-only");
    }
    const done = renderPhoto(gen).then(
      () => {
        if (gen === photoGen) photo = { kind: "ready" };
      },
      (err: unknown) => {
        if (gen !== photoGen) return;
        const message = `${errorMessage(err)}.${file ? heicHint(file) : ""} Choose a photo again before saving.`;
        photo = { kind: "failed", message };
        if (empty) empty.textContent = "Choose another photo";
        meta.classList.remove("sr-only");
        meta.textContent =
          empty && !empty.hidden
            ? message
            : "Showing the previous photo. " + message;
        setStatus(message, true);
      },
    );
    photo = { kind: "preparing", done };
    return done;
  }

  async function renderPhoto(gen: number): Promise<void> {
    const img = loadedImage ?? (source && (await loadImageFile(source)));
    if (gen !== photoGen || img === null) return;
    loadedImage = img;
    // Keep her crop and tone even if the page closes during export.
    let backup: Promise<void> | undefined;
    if (source && gen !== recoverable?.gen) {
      recoverable = { image: { source, rotation, fix }, gen };
      backup = changed?.();
    }
    const { widthIn, heightIn } = readDims();
    const prepared = await prepareImage(img, rotation, fix, {
      widthIn,
      heightIn,
    });
    await backup;
    if (gen !== photoGen) {
      URL.revokeObjectURL(prepared.previewUrl);
      return;
    }
    if (lastPreviewUrl !== null) URL.revokeObjectURL(lastPreviewUrl);
    preparedBlob = prepared.blob;
    lastPreviewUrl = prepared.previewUrl;
    showPhoto(
      prepared.previewUrl,
      prepared.width,
      prepared.height,
      prepared.blob.size,
    );
    void wall.show(prepared.blob, readDims());
  }

  /** URL of the displayed photo, honoring srcset, or "" when there's none. */
  function sharePhotoUrl(): string {
    if (photo.kind !== "ready" || refixPending) return "";
    // currentSrc may still describe the old picture until the next paint.
    if (lastPreviewUrl !== null) return lastPreviewUrl;
    const img = document.querySelector("#photo-wrap img");
    if (!(img instanceof HTMLImageElement)) return "";
    return img.currentSrc === "" ? img.src : img.currentSrc;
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
    const frameImg =
      document.querySelector<HTMLImageElement>("#photo-wrap img");
    if (frameImg !== null) {
      replacePhoto(frameImg, url);
      frameImg.width = width;
      frameImg.height = height;
      frameImg.style.setProperty("--ar", (width / height).toFixed(4));
    }
    meta.classList.remove("sr-only");
    const mb = bytes / 1048576;
    const size =
      mb >= 1
        ? `${mb.toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;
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
      preparedBlob !== null ||
      photo.kind !== "ready"
    )
      return true;
    const gen = photoGen;
    meta.textContent = "Loading the saved photo…";
    try {
      const blob = await api.getPhoto(`src/content/paintings/${saved.image}`);
      if (!blob) throw new Error("Missing saved photo");
      const img = await loadImageFile(blob);
      if (gen !== photoGen || !main.isConnected) return true;
      source = blob;
      loadedImage = img;
      lastPreviewUrl = URL.createObjectURL(blob);
      showPhoto(lastPreviewUrl, img.naturalWidth, img.naturalHeight, blob.size);
      meta.textContent = "";
      return true;
    } catch (err) {
      if (gen !== photoGen || !main.isConnected) return true;
      reportError("studio.photo_refresh_failed", err);
      meta.textContent =
        "The new photo couldn’t load. Reopen the painting before sharing it.";
      setStatus(meta.textContent, true);
      return false;
    }
  }

  /** Crop a chosen photo or the saved original. Only local practice can
   * use the smaller web copy, which may also predate the latest save. */
  async function photoToFix(imagePath: string | null) {
    if (loadedImage && source) return { img: loadedImage, blob: source };
    let blob: Blob | null;
    if (imagePath !== null) {
      blob = await api.getPhoto(imagePath);
    } else {
      if (!(await useOverlayMode()))
        throw new Error(
          "Retry loading this painting before cropping the saved photo.",
        );
      const img = document.querySelector<HTMLImageElement>("#photo-wrap img");
      const src =
        img === null ? "" : img.currentSrc !== "" ? img.currentSrc : img.src;
      if (src === "") return null;
      const res = await fetch(src);
      blob = res.ok ? await res.blob() : null;
    }
    if (blob === null) return null;
    return { img: await loadImageFile(blob), blob };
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
          const gen = photoGen;
          const original = await photoToFix(await imagePath());
          if (gen !== photoGen || !btn.isConnected || btn.disabled) return;
          if (original === null) {
            setStatus("Couldn't open this photo to crop it.", true);
            return;
          }
          const chosen = await openPhotoFix(original.img, rotation, fix);
          if (chosen === null || gen !== photoGen) return;
          // Remember "Whole photo" so the next adjustment doesn't guess
          // edges again. An unchanged photo needs no lossy re-export.
          const unchanged = isNoop(fix) && isNoop(chosen);
          fix = chosen;
          if (unchanged) return;
          loadedImage = original.img;
          source = original.blob;
          await preparePhoto();
        } catch (err) {
          if (btn.isConnected) setStatus(errorMessage(err), true);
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

  /** Debounces model rebuilds for dimension typing, so "20" builds once.
   * Photo and rotation changes rebuild immediately. */
  let arBuildTimer = 0;

  function cancelResize() {
    window.clearTimeout(arBuildTimer);
    arBuildTimer = 0;
  }

  function scheduleArBuild(reshape: boolean): void {
    // Typing the depth mustn't cancel a pending width or height change.
    refixPending ||= reshape;
    cancelResize();
    arBuildTimer = window.setTimeout(() => {
      arBuildTimer = 0;
      if (!room.isConnected) return;
      if (refixPending) void preparePhoto();
      else if (preparedBlob !== null) void wall.show(preparedBlob, readDims());
    }, 900);
  }

  const input = maybe("de-photo") ?? maybe("de-replace-file");
  maybe("de-replace")?.addEventListener("click", () => input?.click());
  input?.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (file) void preparePhoto(file);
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

  document.addEventListener(
    "astro:before-swap",
    () => {
      photoGen++;
      wall.clear();
      cancelResize();
      if (lastPreviewUrl !== null) URL.revokeObjectURL(lastPreviewUrl);
    },
    { once: true },
  );
  return {
    onChange(callback: () => Promise<void>) {
      changed = callback;
    },
    snapshot(): MainPhoto | null {
      return recoverable?.image ?? null;
    },
    get backupGeneration() {
      return recoverable?.gen;
    },
    restore(saved: MainPhoto) {
      if (
        !room.isConnected ||
        photoGen !== 0 ||
        !(saved.source instanceof Blob)
      )
        return false;
      void preparePhoto(undefined, saved);
      return true;
    },
    photoSettled,
    sharePhotoUrl,
    initPhotoFix,
    refreshSavedPhoto,
    modelBlobs(save: { status: typeof setStatus }, size: Dims) {
      if (!preparedBlob) return null;
      // A save just after typing should share the pending size update.
      if (arBuildTimer && room.isConnected) {
        cancelResize();
        void wall.show(preparedBlob, readDims());
      }
      return wall.forSave(save.status, preparedBlob, size);
    },
    resize(id: "de-w" | "de-h" | "de-d") {
      scheduleArBuild(!isNoop(fix) && id !== "de-d");
    },
    get preparedBlob() {
      return preparedBlob;
    },
    get photoGen() {
      return photoGen;
    },
  };
}
export type Photos = ReturnType<typeof createPhotos>;
