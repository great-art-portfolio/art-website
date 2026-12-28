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
