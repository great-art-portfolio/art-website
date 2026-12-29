import { BANNER_PATH } from "../../lib/studio-settings";
import {
  bannerStatus,
  expiryForDuration,
  formatAnnouncement,
  parseAnnouncement,
  type Banner,
} from "../../lib/banner";
import { api, ApiError, getApiToken } from "../../lib/api";
import { $, isLocalPreview } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { parseBannerPreview } from "../../lib/schemas";
import { translationFor } from "../../lib/translations";
import { todayKey } from "../../lib/painting-edit";
import { reportError } from "../../lib/report";
import { onStudioPage, setStatus, fadeIn, useOverlayMode } from "./common";

/** Dev-only banner preview. Without a publishing backend, the banner is kept
 * in this browser's storage and the homepage renders it in place of the
 * baked one. */
const BANNER_PREVIEW_KEY = "studio-banner-preview-v1";

function loadBannerPreview(): Banner | null {
  try {
    const raw = window.localStorage.getItem(BANNER_PREVIEW_KEY);
    if (raw === null) return null;
    const preview = parseBannerPreview(JSON.parse(raw) as unknown);
    if (preview === null || preview.text.trim() === "") return null;
    const expires = preview.expires ?? null;
    return {
      text: preview.text.slice(0, 280),
      ...(preview.starts ? { starts: preview.starts } : {}),
      expires: expires === "" ? null : expires,
    };
  } catch {
    return null;
  }
}

function storeBannerPreview(banner: Banner): void {
  try {
    window.localStorage.setItem(BANNER_PREVIEW_KEY, JSON.stringify(banner));
  } catch {
    // Storage is unavailable in private mode, so the preview lasts for this
    // page only.
  }
}

function clearBannerPreview(): void {
  try {
    window.localStorage.removeItem(BANNER_PREVIEW_KEY);
  } catch {
    // ignore
  }
}

/** Shows the Remove button only while a banner exists. */
function setBannerRemovable(has: boolean): void {
  $("announce-clear").hidden = !has;
}

onStudioPage("f-announce", () => {
  const field = $("f-announce");
  const first = $("f-start");
  const last = $("f-end");
  const duration = $("f-duration");
  const save = $("announce-save");
  const clear = $("announce-clear");
  const meta = $("announce-meta");
  // The text and its dates are one saved note. Keep the form locked
  // until all three are known, including the first, empty banner.
  let loadedBanner: string | null = null;
  const setBannerBusy = (busy: boolean): void => {
    for (const control of [field, first, last, duration, save, clear])
      control.disabled = busy;
  };
  const applyDuration = () => {
    if (duration.value === "custom" || !first.validity.valid) return;
    last.value =
      duration.value === ""
        ? ""
        : expiryForDuration(Number(duration.value), first.value || todayKey());
  };
  // The preview updates as she types. It fades with opacity only, so
  // reduced motion keeps it.
  let previewGen = 0;
  let previewFade: Animation | null = null;
  const syncBannerPreview = (): void => {
    const preview = document.getElementById("banner-preview");
    if (preview === null) return;
    const text = $("f-announce").value.trim().slice(0, 280);
    const gen = ++previewGen;
    // Cancel any running fade so a stale fade-out doesn't dim new text.
    if (previewFade !== null) {
      previewFade.cancel();
      previewFade = null;
    }
    if (text === "") {
      if (preview.hidden) return;
      // Fade the text out before hiding the element. A new keystroke
      // cancels the hide below.
      if (typeof preview.animate === "function") {
        const out = preview.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 180,
        });
        previewFade = out;
        out.onfinish = () => {
          if (gen !== previewGen) return;
          preview.hidden = true;
          preview.textContent = "";
        };
        return;
      }
      preview.hidden = true;
      preview.textContent = "";
      return;
    }
    const showing = preview.hidden;
    preview.textContent = text;
    preview.hidden = false;
    if (showing && typeof preview.animate === "function") {
      previewFade = preview.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 220,
      });
    }
  };
  // Returning to a tab on a new Calgary day changes the status and any
  // preset that starts today. Never reload the note over unsaved edits.
  let day = todayKey();
  let statusText = scheduleHint;
  function refreshDay() {
    if (save.disabled || day === todayKey()) return;
    day = todayKey();
    if (!first.value && duration.value && last.validity.valid) applyDuration();
    meta.textContent = statusText();
  }
  window.addEventListener("focus", refreshDay);
  document.addEventListener("visibilitychange", refreshDay);
  document.addEventListener(
    "astro:before-swap",
    () => {
      window.removeEventListener("focus", refreshDay);
      document.removeEventListener("visibilitychange", refreshDay);
    },
    { once: true },
  );
  // An existing note always keeps its exact dates, even after a text edit.
  function displayBanner(banner: Banner, preview = false) {
    field.value = banner.text;
    first.value = banner.starts ?? "";
    duration.value = !banner.text ? "7" : banner.expires ? "custom" : "";
    last.value = banner.expires ?? "";
    applyDuration();
    syncBannerPreview();
    setBannerRemovable(!!banner.text);
    statusText = () =>
      (preview ? "Preview kept in this browser. " : "") + bannerStatus(banner);
    meta.textContent = statusText();
    fadeIn(meta);
  }
  function scheduleHint(): string {
    return first.value && first.value > todayKey()
      ? "Saving replaces the current note. The new one will appear on the first day you chose."
      : "";
  }
  function editSchedule() {
    statusText = scheduleHint;
    meta.textContent = statusText();
  }
  field.addEventListener("input", syncBannerPreview);
  first.addEventListener("input", () => {
    editSchedule();
    applyDuration();
  });
  last.addEventListener("input", () => {
    editSchedule();
    duration.value = last.value ? "custom" : "";
  });
  duration.addEventListener("change", () => {
    editSchedule();
    applyDuration();
    if (duration.value === "custom") last.focus();
  });
  function loadBanner(raw: string) {
    if (!field.isConnected) return;
    loadedBanner = raw;
    const saved = parseAnnouncement(raw);
    const preview =
      !saved.text && isLocalPreview() && getApiToken() === ""
        ? loadBannerPreview()
        : null;
    displayBanner(preview ?? saved, preview !== null);
    setBannerBusy(false);
  }
  api
    .getBanner()
    .then(loadBanner)
    .catch(async (err: unknown) => {
      if (!field.isConnected) return;
      if (await useOverlayMode()) return loadBanner("");
      meta.textContent =
        err instanceof ApiError && err.status === 401
          ? "Your sign-in has run out. Reload the page and enter the code from your email."
          : "Couldn’t load the banner. Reload the page to try again.";
      fadeIn(meta);
      reportError("studio.banner_load_failed", err);
    });

  clear.addEventListener("click", () => void saveBanner(true));
  save.addEventListener("click", () => void saveBanner(false));

  async function saveBanner(clearMode: boolean) {
    if (save.disabled || loadedBanner === null) return;
    const text = clearMode ? "" : field.value.trim().slice(0, 280);
    if (!clearMode) {
      if (!text) {
        setStatus(
          "Write the announcement first — or Remove banner.",
          true,
          3500,
        );
        field.focus();
        return;
      }
      // WebKit can return false from checkValidity() after a preset
      // clears a valid optional date. Read the current state directly.
      if (!first.validity.valid || !last.validity.valid) {
        setStatus("Please finish entering the date.", true);
        (!first.validity.valid ? first : last).focus();
        return;
      }
      applyDuration();
      if (duration.value && !last.value) {
        setStatus("Pick a last day or choose No end date.", true);
        last.focus();
        return;
      }
      if (last.value && last.value < first.value) {
        setStatus("The last day can’t be before the first day.", true);
        last.focus();
        return;
      }
      if (last.value && last.value < todayKey()) {
        setStatus("Choose today or a later date for the last day.", true);
        last.focus();
        return;
      }
    }
    const body = formatAnnouncement(text, last.value || null, first.value);
    const parsed = parseAnnouncement(body);
    setBannerBusy(true);
    setStatus("Publishing banner… (live in a few minutes)");
    try {
      const translation = parsed.text
        ? await translationFor("banner", "", {
            title: parsed.text,
            description: "",
            alt: "",
            medium: "",
          }).catch(() => null)
        : null;
      await api.commitFiles(
        "Update homepage banner",
        [
          { path: BANNER_PATH, blob: body },
          ...(translation === null ? [] : [translation]),
        ],
        [],
        { [BANNER_PATH]: loadedBanner },
      );
      loadedBanner = body;
      clearBannerPreview();
      if (!field.isConnected) return;
      displayBanner(parsed);
      setStatus(
        !parsed.text
          ? "Banner cleared."
          : parsed.starts && parsed.starts > todayKey()
            ? "Banner scheduled."
            : "Banner updated on the homepage.",
      );
    } catch (err) {
      if (
        !(err instanceof ApiError && err.status === 409) &&
        (await useOverlayMode())
      ) {
        if (!parsed.text) clearBannerPreview();
        else storeBannerPreview(parsed);
        if (!field.isConnected) return;
        displayBanner(parsed, !!parsed.text);
        setStatus(
          !parsed.text
            ? "Banner cleared in this browser."
            : "Banner preview kept in this browser — open the homepage to see it.",
        );
        return;
      }
      if (field.isConnected) setStatus(errorMessage(err), true);
      reportError("studio.banner_failed", err);
    } finally {
      setBannerBusy(false);
    }
  }
});
