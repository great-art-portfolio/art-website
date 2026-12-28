import { wireLanguageChoices } from "../StudioSettings";
import { api, getApiToken, setApiToken } from "../../lib/api";
import { $, maybe } from "../../lib/dom";
import { wireDrawers } from "../../lib/drawer";
import { onStudioPage, setStatus, useOverlayMode } from "./common";

let netListenersWired = false;

/** Shows which offline features this browser supports and whether it's
 * online. */
async function refreshCapabilities(): Promise<void> {
  const sw = "serviceWorker" in navigator ? "on" : "unavailable";
  let sync = "unavailable";
  try {
    const reg = await navigator.serviceWorker.ready;
    // `sync` isn't in the DOM typings. Probing with `in` avoids a cast and
    // reports "unavailable" when it's missing.
    sync = "sync" in reg && reg.sync !== undefined ? "on" : "unavailable";
  } catch {
    // No service worker, so offline mode is unavailable.
  }
  const capSw = maybe("cap-sw");
  const capSync = maybe("cap-sync");
  const capNet = maybe("cap-net");
  if (capSw !== null) capSw.textContent = sw;
  if (capSync !== null) capSync.textContent = sync;
  if (capNet !== null)
    capNet.textContent = navigator.onLine ? "online" : "offline";
  if (!netListenersWired) {
    netListenersWired = true;
    window.addEventListener("online", () => {
      const el = maybe("cap-net");
      if (el !== null) el.textContent = "online";
    });
    window.addEventListener("offline", () => {
      const el = maybe("cap-net");
      if (el !== null) el.textContent = "offline";
    });
  }
}

async function refreshFlags(): Promise<void> {
  try {
    const s = await api.status();
    const flagEmail = maybe("flag-email");
    const flagPush = maybe("flag-push");
    const flagSocial = maybe("flag-social");
    if (flagEmail !== null) flagEmail.textContent = s.email ? "on" : "off";
    if (flagPush !== null) flagPush.textContent = s.push ? "on" : "off";
    if (flagSocial !== null)
      flagSocial.textContent = s.socialPost ? "on (auto)" : "off";
  } catch {
    // No API here, such as under astro dev. Say so instead of leaving "…".
    for (const id of ["flag-email", "flag-push", "flag-social"]) {
      const el = maybe(id);
      if (el !== null) el.textContent = "unavailable in this preview";
    }
  }
}

onStudioPage("admin-token", () => {
  wireLanguageChoices(useOverlayMode, setStatus);
  // Animate the Advanced drawer in script for consistent easing.
  wireDrawers(document, "#sec-info details");
  const tokenInput = $("admin-token");
  tokenInput.value = getApiToken();
  tokenInput.addEventListener("change", () => {
    setApiToken(tokenInput.value.trim());
    setStatus("Token saved on this device.");
    void refreshFlags();
  });
  void refreshFlags();
  void refreshCapabilities();
});
