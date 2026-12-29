import { parseAnnouncement } from "../../lib/banner";
import { api, ApiError } from "../../lib/api";
import { BANNER_PATH } from "../../lib/studio-settings";
import { reportError } from "../../lib/report";
import {
  SITE_LANGUAGES,
  translationFor,
  type TranslationFile,
} from "../../lib/translations";
import { sourceHash, type PaintingWords } from "../../i18n/painting-text";
import type { LocalPainting } from "./collection";

/** Done this session, so a dashboard revisit before the rebuild lands
 * doesn't translate the same words again. */
const CAUGHT_UP_KEY = "studio-translated-v2";
type Pending = TranslationFile & {
  key: string;
  source: string;
  snapshot: string;
};

/**
 * Translates whatever the build found missing (paintings saved while the
 * translator was down, or every painting after she switches a language
 * on), committing a few at a time. Runs quietly after the list loads;
 * leaving the page midway just leaves the rest for next time.
 */
let catchingUp = false;

export async function catchUpTranslations(
  rows: LocalPainting[],
): Promise<void> {
  // One run at a time: the dashboard refreshes after every action, and the
  // module lives across page changes.
  if (catchingUp) return;
  const el = document.getElementById("translations-behind");
  if (el === null) return;
  let behind: { paintings: string[]; banner: boolean };
  try {
    const raw = JSON.parse(el.textContent ?? "{}") as {
      paintings?: unknown;
      banner?: unknown;
    };
    behind = {
      paintings: Array.isArray(raw.paintings)
        ? raw.paintings.filter((p): p is string => typeof p === "string")
        : [],
      banner: typeof raw.banner === "string" && raw.banner !== "",
    };
  } catch {
    return;
  }
  const done = new Set<string>();
  try {
    for (const d of JSON.parse(
      sessionStorage.getItem(CAUGHT_UP_KEY) ?? "[]",
    ) as unknown[])
      if (typeof d === "string") done.add(d);
  } catch {
    // Nothing remembered: everything listed is tried once.
  }
  const remember = (key: string): void => {
    done.add(key);
    try {
      sessionStorage.setItem(CAUGHT_UP_KEY, JSON.stringify([...done]));
    } catch {
      // Storage blocked: a later visit may try it again.
    }
  };
  catchingUp = true;
  try {
    // A few at a time, so leaving the page keeps what's done.
    let batch: Pending[] = [];
    const flush = async (): Promise<void> => {
      const fresh = batch;
      batch = [];
      if (fresh.length === 0) return;
      await api.commitFiles(
        fresh.length === 1
          ? "Translate for the other-language pages"
          : `Translate ${fresh.length} paintings for the other-language pages`,
        fresh.map(({ path, blob }) => ({ path, blob })),
        [],
        Object.fromEntries(
          fresh.flatMap((f) => [
            [f.path, f.basis],
            [f.source, f.snapshot],
          ]),
        ),
      );
      for (const file of fresh) if (file.complete) remember(file.key);
    };
    const queue = async (
      path: string,
      snapshot: string,
      words: PaintingWords,
    ) => {
      const key = [path, sourceHash(words), ...SITE_LANGUAGES].join("|");
      if (done.has(key)) return;
      const file = await translationFor(
        path ? "painting" : "banner",
        path,
        words,
      ).catch(() => undefined);
      if (file === undefined) return; // Retry on the next dashboard visit.
      if (file === null) remember(key);
      else batch.push({ ...file, key, source: path || BANNER_PATH, snapshot });
      if (batch.length >= 3) await flush();
    };
    for (const r of rows) {
      if (r.trash || !r.snapshot || !behind.paintings.includes(r.mdPath))
        continue;
      await queue(r.mdPath, r.snapshot, {
        title: r.title,
        description: r.description,
        alt: r.alt,
        medium: r.medium,
      });
    }
    if (behind.banner) {
      const raw = await api.getBanner().catch(() => "");
      const title = parseAnnouncement(raw).text;
      if (title)
        await queue("", raw, { title, description: "", alt: "", medium: "" });
    }
    await flush();
  } catch (err: unknown) {
    // Another save won. The next visit checks its current words.
    if (!(err instanceof ApiError && err.status === 409))
      reportError("studio.translation_catchup_failed", err);
  } finally {
    catchingUp = false;
  }
}
