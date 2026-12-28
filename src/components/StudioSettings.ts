import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { reportError } from "../lib/report";
import { LANGUAGES_PATH, type SettingPath } from "../lib/studio-settings";
import { isLocale } from "../i18n/locales";

type PracticeCheck = () => Promise<boolean>;
export type OpenSetting =
  | { mode: "practice" }
  | {
      mode: "repo";
      readonly text: string;
      save(message: string, next: string): Promise<void>;
    };

/** A field can be edited only after we know what its save would replace.
 * Keep the same backend for the life of this page, including after errors. */
export async function openSetting(
  path: SettingPath,
  practice: PracticeCheck,
): Promise<OpenSetting> {
  if (await practice()) return { mode: "practice" };
  const raw = await api.getPaintingFile(path);
  if (raw === null) throw new Error("Couldn't read " + path);
  let text = raw;
  return {
    mode: "repo",
    get text() {
      return text;
    },
    async save(message, next) {
      await api.commitFiles(message, [{ path, blob: next }], [], {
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

export function wireLanguageChoices(
  practice: PracticeCheck,
  status: (text: string, error?: boolean) => void,
): void {
  const box = document.getElementById("lang-choices");
  const save = document.getElementById("lang-save");
  if (
    !(box instanceof HTMLFieldSetElement) ||
    !(save instanceof HTMLButtonElement) ||
    save.dataset.wired
  )
    return;
  save.dataset.wired = "1";
  const choices = [
    ...box.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ];
  const busy = (on: boolean) => {
    box.disabled = save.disabled = on;
  };
  const init = async () => {
    const setting = await openSetting(LANGUAGES_PATH, practice);
    if (!save.isConnected) return;
    if (setting.mode === "repo") {
      const codes = languages(setting.text);
      for (const choice of choices)
        choice.checked = codes.includes(choice.value);
    }
    busy(false);
    box.addEventListener("change", () => status(""));
    save.addEventListener("click", async () => {
      if (save.disabled) return;
      if (setting.mode === "practice") {
        status("Practice mode: languages only save on the live site.");
        return;
      }
      const codes = choices.filter((c) => c.checked).map((c) => c.value);
      const n = codes.length;
      busy(true);
      status("Saving languages…");
      try {
        await setting.save(
          n === 0
            ? "Site languages: English only"
            : `Site languages: English and ${n} more`,
          JSON.stringify({ languages: codes }, null, 2) + "\n",
        );
        if (save.isConnected)
          status(
            n === 0
              ? "Saved — the site goes back to English only in a few minutes."
              : "Saved — the language pages update in a few minutes. Open the Collection page afterwards and any new language gets its translations.",
          );
      } catch (err) {
        if (save.isConnected) status(errorMessage(err), true);
      } finally {
        busy(false);
      }
    });
  };
  void init().catch((err: unknown) => {
    reportError("studio.language_load_failed", err);
    if (save.isConnected) {
      save.textContent = "Reload to edit languages";
      status(
        "Couldn't load the saved languages. Reload the page to try again.",
        true,
      );
    }
  });
}
