/** These single files are imported by the static build. Always compare
 * edits against the text loaded from the repository, never the build. */
export const BANNER_PATH = "src/content/announcement.txt";
export const LANGUAGES_PATH = "src/content/languages.json";
export const INSTAGRAM_PATH = "src/content/instagram.txt";

const conflicts = {
  [BANNER_PATH]:
    "The banner changed since you opened it. Nothing was saved. Copy any words you want to keep, then reload to check the latest banner.",
  [LANGUAGES_PATH]:
    "The languages changed since you opened this page. Nothing was saved. Reload to check the latest choices.",
  [INSTAGRAM_PATH]:
    "The Instagram handle changed since you opened this page. Nothing was saved. Reload to check the latest handle.",
};

export type SettingPath = keyof typeof conflicts;

export function isSetting(path: string): path is SettingPath {
  return Object.hasOwn(conflicts, path);
}

export function settingConflict(path: SettingPath): string {
  return conflicts[path];
}

/** A dashboard translation can finish after the artist has saved newer
 * words. Protect the English and translation together. A painting named
 * announcement keeps its .md suffix because the banner owns that name. */
export function translationSource(path: string): string | null {
  const name =
    /^src\/content\/translations\/([A-Za-z0-9][A-Za-z0-9 _.-]*)\.json$/.exec(
      path,
    )?.[1];
  if (!name) return null;
  if (name === "announcement") return BANNER_PATH;
  const file = /^announcement(?:\.md)+$/i.test(name) ? name : name + ".md";
  return "src/content/paintings/" + file;
}
