import { api } from "../../lib/api";
import { loadImageFile, prepareImage } from "../../lib/image";
import { isNoop, rotateQuad, type PhotoFix } from "../../lib/photo-fix";
import { openPhotoFix } from "../PhotoFix";
import type { ParsedPainting } from "../../lib/painting-edit";
import {
  arModes,
  loadArTooling,
  loadModelViewer,
  wireWallAr,
} from "../../lib/vendor-loader";
import { $, maybe } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { reportError } from "../../lib/report";
import { editorStatus as setStatus, useOverlayMode } from "../studio/common";
import { type Dims, readDims } from "./fields";
import type { PaintingSave } from "./session";
import { initAr } from "../painting/viewer";

/** The deployed model can predate a resize or a new photo. Compare it
 * against the file, never against restored or half-typed form fields. */
export function initSavedAr(
  main: HTMLElement,
  saved: ParsedPainting | "practice" | null,
) {
  const mount = main.querySelector<HTMLElement>("#ar-mount");
  const stage = maybe("ar-stage");
  const hint = maybe("de-ar-waiting");
  // A replacement chosen during the read owns its own preview.
  if (!mount || !stage || !hint || hint.hidden) return;
  if (saved === "practice") return initAr();
  const matches =
    saved &&
    !saved.trash &&
    !saved.sold &&
    (saved.photoVersion || saved.uploadId) === main.dataset.photoVersion &&
    Number(saved.widthIn) === Number(mount.dataset.width) &&
    Number(saved.heightIn) === Number(mount.dataset.height) &&
    Number(saved.depthIn) === Number(mount.dataset.depth) &&
    saved.modelGlb === main.dataset.glb?.split("?")[0] &&
    saved.modelUsdz === main.dataset.usdz?.split("?")[0];
  if (matches) return initAr();
  stage.hidden = true;
  hint.textContent = !saved
    ? "Reopen the painting to check its wall preview."
    : saved.sold || saved.trash
      ? "The wall preview is hidden for this painting."
      : !saved.widthIn || !saved.heightIn
        ? "Add width and height and save to build a wall preview."
        : saved.modelGlb
          ? "The preview is updating. Reopen the painting in a few minutes."
          : "The wall preview is hidden. Save changes to try building it again.";
}

/** One instance per mounted room. A detached room cannot supply the next
 * painting's image, suggestion or model, even when its export resolves late. */
export function createPhotos(
  room: HTMLElement,
  clearSuggestions: (replacing: boolean) => void,
  clearShareStatus: () => void,
) {
  // Photo state: the prepared upload blob, its rotation, and the preview models
  // built from it. The models are rebuilt whenever any of these change.
  let loadedImage: HTMLImageElement | null = null;
  let preparedBlob: Blob | null = null;
  let lastPreviewUrl: string | null = null;
  let rotation: 0 | 90 | 180 | 270 = 0;
  /** Crop & adjust on the loaded photo, kept through rotations. */
  let fix: PhotoFix | null = null;
  let photoGen = 0;
  let uploadGen = 0;
  let arBuildGen = 0;
  let viewerGen = 0;
  let previewModels: { sig: string; glb: Blob; usdz: Blob } | null = null;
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
      setStatus("Getting the photo ready…");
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

  function modelSig(): string | null {
    if (preparedBlob === null) return null;
    const { widthIn, heightIn, depthIn } = readDims();
    return [photoGen, rotation, widthIn, heightIn, depthIn]
      .map(String)
      .join("|");
  }

  function preparePhoto(file?: File): Promise<void> {
    clearShareStatus();
    clearSuggestions(file !== undefined);
    window.clearTimeout(arBuildTimer);
    refixPending = false;
    const gen = ++uploadGen;
    arBuildGen += 1;
    if (file) {
      loadedImage = null;
      rotation = 0;
      fix = null;
    }
    // Neither the helper nor a failed replacement should use the last JPEG.
    preparedBlob = null;
    previewModels = null;
    const done = renderPhoto(gen, file).then(
      () => {
        if (gen === uploadGen) photo = { kind: "ready" };
      },
      (err: unknown) => {
        if (gen !== uploadGen) return;
        const message = `${errorMessage(err)}.${file ? heicHint(file) : ""} Choose a photo again before saving.`;
        photo = { kind: "failed", message };
        setStatus(message, true);
      },
    );
    photo = { kind: "preparing", done };
    return done;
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
    lastPreviewUrl = prepared.previewUrl;
    showPhoto(
      prepared.previewUrl,
      prepared.width,
      prepared.height,
      prepared.blob.size,
    );
    await autoBuildAr();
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
    const frameImg =
      document.querySelector<HTMLImageElement>("#photo-wrap img");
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
      preparedBlob !== null ||
      photo.kind !== "ready"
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

  /** Crop a chosen photo or the saved original. Only local practice can
   * use the smaller web copy, which may also predate the latest save. */
  async function photoToFix(
    imagePath: string | null,
  ): Promise<HTMLImageElement | null> {
    if (loadedImage !== null) return loadedImage;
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
          // Remember "Whole photo" so the next adjustment doesn't guess
          // edges again. An unchanged photo needs no lossy re-export.
          const unchanged = isNoop(fix) && isNoop(chosen);
          fix = chosen;
          if (unchanged) return;
          loadedImage = img;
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

    const waiting = maybe("de-ar-waiting");
    const stage = maybe("ar-stage");
    if (stage === null) return;
    if (waiting !== null) waiting.hidden = true;
    stage.hidden = false;
    stage.innerHTML =
      '<p class="ar-waiting">Building the 3D preview — about 5 seconds…</p>';
    const stale = (): boolean =>
      buildId !== arBuildGen ||
      !room.isConnected ||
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

    void loadModelViewer()
      .then(() => {
        if (
          vGen !== viewerGen ||
          !room.isConnected ||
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
        if (vGen !== viewerGen || !room.isConnected || !stage.isConnected)
          return;
        stage.innerHTML =
          '<p class="ar-waiting">The 3D preview didn\u2019t build — you can still save without it.</p>';
      });
  }

  /** Debounces model rebuilds for dimension typing, so "20" builds once.
   * Photo and rotation changes rebuild immediately. */
  let arBuildTimer = 0;

  function scheduleArBuild(reshape: boolean): void {
    // Typing the depth mustn't cancel a pending width or height change.
    refixPending ||= reshape;
    window.clearTimeout(arBuildTimer);
    arBuildTimer = window.setTimeout(() => {
      if (!room.isConnected) return;
      if (refixPending) void preparePhoto();
      else if (preparedBlob !== null) void autoBuildAr();
    }, 900);
  }

  /** Model blobs for the current photo and dimensions. Builds them only when
   * the preview doesn't already have matching ones. */
  async function modelBlobs(
    save: Pick<PaintingSave, "status" | "active">,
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
      const dims = estimateDims(
        arImg,
        size.widthIn,
        size.heightIn,
        size.depthIn,
      );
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

  const draftInput = maybe("de-photo");
  draftInput?.addEventListener("change", () => {
    const file = draftInput.files?.[0];
    draftInput.value = "";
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

  const replaceBtn = maybe("de-replace");
  const replaceFile = maybe("de-replace-file");
  replaceBtn?.addEventListener("click", () => replaceFile?.click());
  replaceFile?.addEventListener("change", () => {
    const file = replaceFile.files?.[0];
    replaceFile.value = "";
    if (file === undefined) return;
    void preparePhoto(file);
  });

  document.addEventListener(
    "astro:before-swap",
    () => {
      uploadGen++;
      arBuildGen++;
      viewerGen++;
      window.clearTimeout(arBuildTimer);
      for (const url of viewerUrls) URL.revokeObjectURL(url);
      if (lastPreviewUrl !== null) URL.revokeObjectURL(lastPreviewUrl);
    },
    { once: true },
  );
  return {
    photoSettled,
    sharePhotoUrl,
    initPhotoFix,
    refreshSavedPhoto,
    modelBlobs,
    resize(id: "de-w" | "de-h" | "de-d") {
      scheduleArBuild(!isNoop(fix) && id !== "de-d");
    },
    get preparedBlob() {
      return preparedBlob;
    },
    get photoGen() {
      return photoGen;
    },
    get uploadGen() {
      return uploadGen;
    },
  };
}
export type Photos = ReturnType<typeof createPhotos>;
