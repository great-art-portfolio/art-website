import { wireLanguageChoices } from "../StudioSettings";
import { api, getApiToken, setApiToken } from "../../lib/api";
import { $, maybe } from "../../lib/dom";
import { wireDrawers } from "../../lib/drawer";
import { onStudioPage, setStatus } from "./common";

let netListenersWired = false;

/** Shows which offline features this browser supports and whether it's
 * online. */
function refreshCapabilities(): void {
  const capSw = maybe("cap-sw");
  const capSync = maybe("cap-sync");
  const capNet = maybe("cap-net");
  if (capSw) capSw.textContent = "unavailable";
  if (capSync) capSync.textContent = "unavailable";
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
  // ready can stay pending forever if registration was blocked. Only
  // report offline features once this browser actually has a worker.
  if (!("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.ready.then((reg) => {
    if (capSw?.isConnected) capSw.textContent = "on";
    if (capSync?.isConnected && "sync" in reg && reg.sync !== undefined)
      capSync.textContent = "on";
  });
}

async function refreshFlags(): Promise<void> {
  // Stay with the Guide that started this read, even after a page swap.
  const flagEmail = $("flag-email");
  const flagPush = $("flag-push");
  const flagSocial = $("flag-social");
  try {
    const s = await api.status();
    flagEmail.textContent = s.email ? "on" : "off";
    flagPush.textContent = s.push ? "on" : "off";
    flagSocial.textContent = s.socialPost ? "on (auto)" : "off";
  } catch {
    for (const flag of [flagEmail, flagPush, flagSocial])
      flag.textContent = "unavailable";
  }
}

onStudioPage("admin-token", () => {
  wireLanguageChoices();
  // Animate the Advanced drawer in script for consistent easing.
  wireDrawers(document, "#sec-info details");
  const tokenInput = $("admin-token");
  tokenInput.value = getApiToken();
  tokenInput.addEventListener("change", () => {
    const token = tokenInput.value.trim();
    const stored = setApiToken(token);
    if (!stored) {
      setStatus(
        "This browser couldn’t update the token. Check its storage settings.",
        true,
      );
      return;
    }
    tokenInput.value = token;
    setStatus(
      !token
        ? "Token cleared."
        : stored === "tab"
          ? "Token kept only in this tab."
          : "Token saved on this device.",
    );
  });
  void refreshFlags();
  refreshCapabilities();
});
