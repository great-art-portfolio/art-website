import { parseAnnouncement } from "../../lib/banner";
import { api } from "../../lib/api";
import { translationFor, type TranslationFile } from "../../lib/translations";
import { parseTranslationFile } from "../../i18n/painting-text";
import type { LocalPainting } from "./collection";

/** Done this session, so a dashboard revisit before the rebuild lands
 * doesn't translate the same words again. */
const CAUGHT_UP_KEY = "studio-translated-v1";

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
  const todo = rows.filter(
    (r) =>
      !r.trash && behind.paintings.includes(r.mdPath) && !done.has(r.mdPath),
  );
  const bannerTodo = behind.banner && !done.has("banner");
  if (todo.length === 0 && !bannerTodo) return;
  catchingUp = true;
  try {
    // A few at a time, so leaving the page keeps what's done.
    let batch: TranslationFile[] = [];
    let pendingKeys: string[] = [];
    const flush = async (): Promise<void> => {
      const keys = pendingKeys;
      pendingKeys = [];
      const fresh = await stillCurrent(batch);
      batch = [];
      if (fresh.length === 0) return;
      await api.commitFiles(
        fresh.length === 1
          ? "Translate for the other-language pages"
          : `Translate ${fresh.length} paintings for the other-language pages`,
        fresh.map(({ path, blob }) => ({ path, blob })),
      );
      for (const key of keys) remember(key);
    };
    for (const r of todo) {
      let failed = false;
      const file = await translationFor("painting", r.mdPath, {
        title: r.title,
        description: r.description,
        alt: r.alt,
        medium: r.medium,
      }).catch(() => {
        failed = true;
        return null;
      });
      if (file !== null) {
        batch.push(file);
        pendingKeys.push(r.mdPath);
      } else if (!failed) {
        remember(r.mdPath);
      }
      if (batch.length >= 3) await flush();
    }
    if (bannerTodo) {
      let failed = false;
      // Her note as it is now, not as the last build saw it.
      const raw = await api.getBanner().catch(() => {
        failed = true;
        return "";
      });
      const text = parseAnnouncement(raw).text;
      const file =
        failed || text === ""
          ? null
          : await translationFor("banner", "", {
              title: text,
              description: "",
              alt: "",
              medium: "",
            }).catch(() => {
              failed = true;
              return null;
            });
      if (file !== null) {
        batch.push(file);
        pendingKeys.push("banner");
      } else if (!failed) {
        remember("banner");
      }
    }
    await flush();
  } catch (err: unknown) {
    console.error("translation catch-up failed", err);
  } finally {
    catchingUp = false;
  }
}

/** A translation file's `source`; "" for none or unreadable. */
function sourceOf(raw: string | null): string {
  if (raw === null) return "";
  try {
    return parseTranslationFile(JSON.parse(raw)).source;
  } catch {
    return "";
  }
}

/** Drops translations whose file someone else rewrote while these were
 * being made (her own save, say), so a slow catch-up never undoes it. */
async function stillCurrent(
  files: TranslationFile[],
): Promise<TranslationFile[]> {
  const out: TranslationFile[] = [];
  for (const f of files) {
    try {
      const raw = await api.getPaintingFile(f.path);
      if (sourceOf(raw) === f.basis) out.push(f);
    } catch {
      // Transient read error: skip overwriting so a later visit can verify.
    }
  }
  return out;
}
