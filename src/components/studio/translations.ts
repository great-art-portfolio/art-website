import { isExpired, parseAnnouncement } from "../../lib/banner";
import { api, ApiError } from "../../lib/api";
import { BANNER_PATH } from "../../lib/studio-settings";
import { reportError } from "../../lib/report";
import { translationFor, type TranslationFile } from "../../lib/translations";
import type { PaintingWords } from "../../i18n/painting-text";
import type { LocalPainting } from "./collection";

type Pending = TranslationFile & {
  source: string;
  snapshot: string;
};

/**
 * Translates whatever the build found missing (paintings saved while the
 * translator was down, or every painting after she switches a language
 * on), committing a few at a time. Runs quietly after the list loads;
 * leaving the page midway just leaves the rest for next time.
 */
const catchingUp = new WeakSet<HTMLElement>();

export async function catchUpTranslations(
  rows: LocalPainting[],
): Promise<void> {
  // One run per dashboard. A slow reply belongs to the page that asked.
  const el = document.getElementById("translations-behind");
  if (!el || catchingUp.has(el)) return;
  const active = () => el.isConnected;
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
  catchingUp.add(el);
  try {
    // A few at a time, so leaving the page keeps what's done.
    let batch: Pending[] = [];
    const flush = async (): Promise<void> => {
      const fresh = batch;
      batch = [];
      if (!fresh.length || !active()) return;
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
    };
    const queue = async (
      path: string,
      snapshot: string,
      words: PaintingWords,
    ) => {
      // Check the actual file even if we've seen these words before.
      // A rename and undo can leave only the newer title translated.
      const file = await translationFor(
        path ? "painting" : "banner",
        path,
        words,
        active,
      ).catch(() => null);
      if (!file) return;
      batch.push({ ...file, source: path || BANNER_PATH, snapshot });
      if (batch.length >= 3) await flush();
    };
    for (const r of rows) {
      if (!active()) return;
      if (r.trash || !r.snapshot || !behind.paintings.includes(r.mdPath))
        continue;
      await queue(r.mdPath, r.snapshot, {
        title: r.title,
        description: r.description,
        alt: r.alt,
        medium: r.medium,
      });
    }
    if (behind.banner && active()) {
      const raw = await api.getBanner().catch(() => "");
      const { text: title, expires } = parseAnnouncement(raw);
      if (title && !isExpired(expires) && active())
        await queue("", raw, { title, description: "", alt: "", medium: "" });
    }
    await flush();
  } catch (err: unknown) {
    // Another save won. The next visit checks its current words.
    if (!(err instanceof ApiError && err.status === 409))
      reportError("studio.translation_catchup_failed", err);
  } finally {
    catchingUp.delete(el);
  }
}
