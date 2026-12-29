import type { ArModels } from "../../lib/ar";
import { $, maybe } from "../../lib/dom";
import { loadImageFile } from "../../lib/image";
import type { ParsedPainting } from "../../lib/painting-edit";
import { reportError } from "../../lib/report";
import {
  arModes,
  loadArTooling,
  loadModelViewer,
  wireWallAr,
} from "../../lib/vendor-loader";
import { initAr } from "../painting/viewer";
import { editorStatus as setStatus } from "../studio/common";
import type { Dims } from "./fields";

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

interface Preview {
  photo: Blob;
  size: Dims;
  models: Promise<ArModels>;
}

async function build(photo: Blob, size: Dims): Promise<ArModels> {
  const { buildArModels, estimateDims } = await loadArTooling();
  const image = await loadImageFile(photo);
  const { w, h, d } = estimateDims(
    image,
    size.widthIn,
    size.heightIn,
    size.depthIn,
  );
  return buildArModels(image, w, h, d);
}

/** A preview belongs to exactly one exported JPEG and size. The viewer
 * and Save can await the same export, even while it is still running. */
export function createWallPreview() {
  const stage = maybe("ar-stage");
  const waiting = maybe("de-ar-waiting");
  let preview: Preview | undefined;
  let viewerUrls: string[] = [];

  function matches(photo: Blob, size: Dims): boolean {
    return (
      preview?.photo === photo &&
      preview.size.widthIn === size.widthIn &&
      preview.size.heightIn === size.heightIn &&
      preview.size.depthIn === size.depthIn
    );
  }

  function clear(): void {
    preview = undefined;
    for (const url of viewerUrls) URL.revokeObjectURL(url);
    viewerUrls = [];
  }

  async function show(photo: Blob, size: Dims): Promise<void> {
    if (!stage || matches(photo, size)) return;
    clear();
    const next = { photo, size, models: build(photo, size) };
    preview = next;
    if (waiting) waiting.hidden = true;
    stage.hidden = false;
    stage.innerHTML =
      '<p class="ar-waiting">Building the 3D preview — about 5 seconds…</p>';
    const current = () => preview === next && stage.isConnected;
    try {
      const models = await next.models;
      if (!current()) return;
      await loadModelViewer();
      if (!current()) return;
      const glb = URL.createObjectURL(models.glb);
      const usdz = URL.createObjectURL(models.usdz);
      viewerUrls = [glb, usdz];
      showViewer(stage, glb, usdz);
    } catch (err) {
      if (!current()) return;
      clear();
      stage.innerHTML =
        '<p class="ar-waiting">The 3D preview didn\u2019t build — you can still save without it.</p>';
      reportError("studio.model_preview", err);
    }
  }

  async function forSave(
    status: typeof setStatus,
    photo: Blob,
    size: Dims,
  ): Promise<ArModels | null> {
    // Untouched fields can have newer values in the repository. Build
    // those dimensions separately without changing the on-screen preview.
    const cached = matches(photo, size) ? preview?.models : undefined;
    if (!cached) status("Building wall preview… (about 5 seconds)");
    try {
      return await (cached ?? build(photo, size));
    } catch (err) {
      reportError("studio.model_build", err);
      status("Wall preview build failed — saving without it.", true);
      return null;
    }
  }

  return { show, clear, forSave };
}

function showViewer(stage: HTMLElement, glbUrl: string, usdzUrl: string): void {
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
}
