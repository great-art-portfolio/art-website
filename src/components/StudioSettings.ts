import { api, ApiError } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { reportError } from "../lib/report";
import {
  BANNER_PATH,
  LANGUAGES_PATH,
  type SettingPath,
} from "../lib/studio-settings";
import { isLocale } from "../i18n/locales";
import { setStatus, useOverlayMode } from "./studio/common";
import { $ } from "../lib/dom";
import type { TranslationFile } from "../lib/translations";

export type OpenSetting =
  | { mode: "practice" }
  | {
      mode: "repo";
      readonly text: string;
      save(
        message: string,
        next: string,
        translation?: TranslationFile | null,
      ): Promise<void>;
    };

/** A field can be edited only after we know what its save would replace.
 * Keep the same backend for the life of this page, including after errors. */
export async function openSetting(path: SettingPath): Promise<OpenSetting> {
  if (await useOverlayMode()) return { mode: "practice" };
  const raw =
    path === BANNER_PATH
      ? await api.getBanner()
      : await api.getPaintingFile(path);
  if (raw === null) throw new Error("Couldn't read " + path);
  let text = raw;
  return {
    mode: "repo",
    get text() {
      return text;
    },
    async save(message, next, translation) {
      const files = [{ path, blob: next }];
      if (translation) files.push(translation);
      await api.commitFiles(message, files, [], {
        [path]: text,
      });
      text = next;
    },
  };
}

/** The published page can be several minutes behind the studio. Never
 * replace language choices this version of the editor cannot display. */
function languages(text: string): string[] {
  const data: unknown = JSON.parse(text);
  if (
    !data ||
    typeof data !== "object" ||
    !("languages" in data) ||
    !Array.isArray(data.languages) ||
    !data.languages.every((code) => isLocale(code) && code !== "en")
  )
    throw new Error("Unrecognized site languages");
  return data.languages;
}

export function wireLanguageChoices(): void {
  const box = $("lang-choices");
  const save = $("lang-save");
  const choices = [
    ...box.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ];
  const label = save.textContent;
  let setting: OpenSetting | undefined;
  const sync = () => {
    save.disabled = choices.every((c) => c.checked === c.defaultChecked);
  };
  const retry = () => {
    setting = undefined;
    box.disabled = true;
    save.disabled = false;
    save.textContent = "Reload languages";
  };
  const load = async () => {
    // A failed read never enables edits to the build's stale choices.
    box.disabled = save.disabled = true;
    try {
      setting = await openSetting(LANGUAGES_PATH);
      if (!save.isConnected) return;
      if (setting.mode === "repo") {
        const codes = languages(setting.text);
        for (const c of choices)
          c.defaultChecked = c.checked = codes.includes(c.value);
      }
      save.textContent = label;
      box.disabled = false;
      sync();
    } catch (err) {
      reportError("studio.language_load_failed", err);
      if (!save.isConnected) return;
      retry();
      setStatus(
        "Couldn’t check the saved languages. Tap Reload languages to try again.",
        true,
      );
    }
  };
  box.addEventListener("change", () => {
    setStatus("");
    sync();
  });
  save.addEventListener("click", async () => {
    if (save.disabled) return;
    if (!setting) {
      setStatus("");
      await load();
      return;
    }
    if (setting.mode === "practice") {
      setStatus("Practice mode: languages only save on the live site.");
      return;
    }
    const codes = choices.filter((c) => c.checked).map((c) => c.value);
    const n = codes.length;
    box.disabled = save.disabled = true;
    setStatus("Saving languages…");
    try {
      await setting.save(
        n === 0
          ? "Site languages: English only"
          : `Site languages: English and ${n} more`,
        JSON.stringify({ languages: codes }, null, 2) + "\n",
      );
      if (!save.isConnected) return;
      for (const c of choices) c.defaultChecked = c.checked;
      setStatus(
        n === 0
          ? "Saved — the site goes back to English only in a few minutes."
          : "Saved — the language pages update in a few minutes. Open the Collection page afterwards and any new language gets its translations.",
      );
    } catch (err) {
      if (!save.isConnected) return;
      setStatus(errorMessage(err), true);
      if (err instanceof ApiError && err.status === 409) return retry();
    }
    box.disabled = false;
    sync();
  });
  void load();
}
