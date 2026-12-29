/** Typed client for the Pages Functions API. */
import { z } from "zod/mini";
import { getApiToken } from "./studio-token";
export { getApiToken, setApiToken } from "./studio-token";
import {
  announcementSchema,
  commitSchema,
  contactsSchema,
  localBackendSchema,
  notifySchema,
  notifyStatusSchema,
  okSchema,
  countSchema,
  inviteSchema,
  paintingFileSchema,
  paintingFilesSchema,
  statusSchema,
  suggestEnabledSchema,
  suggestionSchema,
  viewsSchema,
} from "./schemas";
import { commitBatches, MAX_FILES } from "./commit-batches";
import type { SiteMetrics } from "./schemas";
import { parsePainting, setTrash, todayKey } from "./painting-edit";
import { slugifyTitle } from "./site";
import type { OtherLocale } from "../i18n/locales";
import {
  parseTranslationFile,
  type PaintingWords,
} from "../i18n/painting-text";

const translationSchema = z.object({
  langs: z.record(z.string(), z.unknown()),
});

function adminHeaders(): HeadersInit {
  const token = getApiToken();
  return token === "" ? {} : { Authorization: `Bearer ${token}` };
}

// Keep an unacknowledged send across reloads. Store only a fingerprint and
// random request id, never her draft. An acknowledged send frees the same
// wording for a future newsletter.
const pendingMail = new Map<string, string>();
async function mailingKey(copy: {
  subject: string;
  body: string;
}): Promise<string> {
  const data = new TextEncoder().encode(
    JSON.stringify([copy.subject, copy.body]),
  );
  const digest = await crypto.subtle.digest("SHA-256", data);
  return (
    "studio-mail-" +
    Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
  );
}

/** HTTP failure carrying the status, so callers can tell a 401 from other
 * errors. */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Fetches JSON and validates it against the endpoint schema, so a field
 * renamed in Functions fails loudly instead of arriving as `undefined`. */
async function request<T>(
  path: string,
  schema: z.ZodMiniType<T>,
  init?: RequestInit,
): Promise<T> {
  const notJson = (status: number): ApiError =>
    // Plain `astro dev` has no Functions runtime and serves HTML 404s.
    // Report the status.
    new ApiError(
      status,
      `The site API didn't answer properly (${status}) — use the live /admin to publish.`,
    );
  const res = await fetch(path, init);
  let raw: unknown;
  try {
    raw = (await res.json()) as unknown;
  } catch {
    throw notJson(res.status);
  }
  // Only painting rooms autosave edits. Never promise recovery elsewhere.
  if (res.status === 401)
    throw new ApiError(
      401,
      "Your sign-in has run out. Copy any unsaved text first. Then reload the page and enter the code from your email.",
    );
  if (!res.ok)
    throw new ApiError(
      res.status,
      errorField(raw) ?? `Request failed (${res.status})`,
    );
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw notJson(res.status);
  return parsed.data;
}

/** The `{ error }` message on a failure body, when it is one. */
function errorField(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  if (!("error" in raw)) return null;
  return typeof raw.error === "string" ? raw.error : null;
}

function bytesToBase64(view: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    bin += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** "Reorder gallery (2 of 3)" when a big save spans several commits. */
function partMessage(message: string, i: number, count: number): string {
  return count === 1 ? message : `${message} (${i + 1} of ${count})`;
}

function textToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

let keyExpires: string | null = null;

/** The site's GitHub key's last day, from the latest collection listing,
 * or null when it never expires or hasn't been asked yet. */
export function publishingKeyExpiry(): string | null {
  return keyExpires;
}

export const api = {
  /** Reads the banner text from the repo. */
  async getBanner(): Promise<string> {
    const data = await request("/api/commit", announcementSchema, {
      signal: AbortSignal.timeout(30_000),
      headers: adminHeaders(),
      cache: "no-store",
    });
    return data.announcement;
  },
  /** Reads a gallery text file (painting .md, translation, languages.json, or
   * instagram.txt), or null only when the file is missing. */
  async getPaintingFile(path: string): Promise<string | null> {
    try {
      const data = await request(
        `/api/commit?path=${encodeURIComponent(path)}`,
        paintingFileSchema,
        {
          headers: adminHeaders(),
          cache: "no-store",
          signal: AbortSignal.timeout(30_000),
        },
      );
      return data.content;
    } catch (err) {
      // Only an absent file permits retrying a new upload.
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  },
  /** Fetches a painting's photo from the repo for AR rebuilds. Null when
   * unavailable. */
  async getPhoto(path: string): Promise<Blob | null> {
    try {
      const res = await fetch(`/api/photo?path=${encodeURIComponent(path)}`, {
        headers: adminHeaders(),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) return null;
      return await res.blob();
    } catch {
      return null;
    }
  },
  async listPaintingFiles(): Promise<string[]> {
    const data = await request("/api/commit", paintingFilesSchema, {
      method: "PUT",
      headers: adminHeaders(),
    });
    keyExpires = data.keyExpires ?? null;
    return data.files;
  },
  /**
   * Commits files to the repo: painting .md and photo, banner text, Instagram
   * handle, languages, translations, or AR models. Pages rebuilds on push, so
   * changes go live a few minutes later.
   */
  async commitFiles(
    message: string,
    files: Array<{ path: string; blob: Blob | string }>,
    deletes: string[] = [],
    expected: Record<string, string | null> = {},
    beforeSend?: () => void,
  ): Promise<void> {
    const batches = commitBatches(files, deletes);
    for (const [i, batch] of batches.entries()) {
      const encoded = await Promise.all(
        batch.files.map(async (f) => ({
          path: f.path,
          contentBase64:
            typeof f.blob === "string"
              ? textToBase64(f.blob)
              : await blobToBase64(f.blob),
        })),
      );
      // Encoding a photo can outlast its editor. Let it check the room
      // and record the pending write immediately before the request.
      beforeSend?.();
      await request("/api/commit", commitSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({
          message: partMessage(message, i, batches.length),
          files: encoded,
          // A translation-only batch checks source files it doesn't write.
          expected:
            batches.length === 1
              ? expected
              : Object.fromEntries(
                  batch.files.map((f) => [f.path, expected[f.path]]),
                ),
          ...(batch.deletes.length ? { delete: batch.deletes } : {}),
        }),
      });
    }
  },
  /** The confirmation belongs to the saved version she saw. A new read
   * may detect a change, but cannot authorize trashing the newer version. */
  async moveToTrash(
    mdPath: string,
    snapshot: string | undefined,
  ): Promise<void> {
    const painting = snapshot ? parsePainting(snapshot) : null;
    if (
      !mdPath ||
      !snapshot ||
      !painting ||
      painting.trash ||
      (await api.getPaintingFile(mdPath)) !== snapshot
    )
      throw new Error(
        "This painting changed. Nothing was moved to trash. Reopen it from the collection to check the latest version.",
      );
    await api.commitFiles(
      `Move to trash: ${painting.title}`,
      [{ path: mdPath, blob: setTrash(snapshot, true, todayKey()) }],
      [],
      { [mdPath]: snapshot },
    );
  },
  /** Keep each painting and all its assets in one conditional commit.
   * Limit the number of GitHub reads per request as well as the file count. */
  async purgePaintings(
    message: string,
    paintings: Array<{ mdPath: string; content: string; paths: string[] }>,
    automatic: boolean,
  ): Promise<void> {
    const batches: (typeof paintings)[] = [];
    let paths = 0;
    for (const painting of paintings) {
      const batch = batches.at(-1);
      if (
        !batch ||
        batch.length >= 20 ||
        paths + painting.paths.length > MAX_FILES
      ) {
        batches.push([painting]);
        paths = painting.paths.length;
      } else {
        batch.push(painting);
        paths += painting.paths.length;
      }
    }
    for (const [i, batch] of batches.entries()) {
      await request("/api/commit", commitSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({
          message: partMessage(message, i, batches.length),
          files: [],
          delete: batch.flatMap((p) => p.paths),
          purge: {
            automatic,
            snapshots: Object.fromEntries(
              batch.map((p) => [p.mdPath, p.content]),
            ),
          },
        }),
      });
    }
  },
  async status(): Promise<{
    stripe: boolean;
    shippo: boolean;
    socialPost: boolean;
    email: boolean;
    push: boolean;
  }> {
    return await request("/api/status", statusSchema, {
      signal: AbortSignal.timeout(15_000),
      headers: adminHeaders(),
    });
  },
  /** True when the writing helper is set up (its key is on the server). */
  async suggestEnabled(): Promise<boolean> {
    try {
      const data = await request("/api/suggest", suggestEnabledSchema, {
        headers: adminHeaders(),
      });
      return data.enabled;
    } catch {
      return false;
    }
  },
  /** Title, description, and alt text ideas from a small photo. */
  async suggest(
    input: {
      image: string;
      title: string;
      medium: string;
      widthIn: number | null;
      heightIn: number | null;
      notes: string;
    },
    signal: AbortSignal,
  ): Promise<{ titles: string[]; description: string; alt: string }> {
    return await request("/api/suggest", suggestionSchema, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...adminHeaders() },
      body: JSON.stringify(input),
    });
  },
  /** Her words in other languages (see functions/api/translate). Every
   * language it managed; throws when it couldn't answer at all. */
  async translate(input: {
    kind: "painting" | "banner";
    words: PaintingWords;
    locales: OtherLocale[];
  }): Promise<Partial<Record<OtherLocale, PaintingWords>>> {
    const data = await request("/api/translate", translationSchema, {
      method: "POST",
      // The provider has 50 seconds. A lost reply mustn't block an
      // English save or the next dashboard visit indefinitely.
      signal: AbortSignal.timeout(60_000),
      headers: { "Content-Type": "application/json", ...adminHeaders() },
      body: JSON.stringify(input),
    });
    return parseTranslationFile(data.langs).langs;
  },
  /** True when the local studio content API responds. Checked per action,
   * not polled. */
  async localBackend(): Promise<boolean> {
    try {
      const res = await fetch("/api/studio-dev", {
        headers: adminHeaders(),
      });
      if (!res.ok) return false;
      const raw = (await res.json()) as unknown;
      const parsed = localBackendSchema.safeParse(raw);
      return parsed.success && parsed.data.local === true;
    } catch {
      return false;
    }
  },
  async paintingViews(): Promise<{
    views: Array<{ slug: string; views: number }>;
    metrics: SiteMetrics | null;
    unconfigured: boolean;
  }> {
    try {
      const data = await request("/api/analytics", viewsSchema, {
        // Leave time for the server’s 15-second Cloudflare timeout.
        signal: AbortSignal.timeout(20_000),
        headers: adminHeaders(),
      });
      return {
        views: data.views,
        metrics: data.metrics ?? null,
        unconfigured: data.unconfigured === true,
      };
    } catch (err) {
      // Plain `astro dev` without Functions answers 404. Other failures throw
      // so metrics never show an outage as "No views yet".
      if (err instanceof ApiError && err.status === 404) {
        return { views: [], metrics: null, unconfigured: true };
      }
      throw err;
    }
  },
  /**
   * Emails the whole list. Blank fields use the standard text. The server
   * fans out the send and reports how many addresses it reached.
   */
  async sendCollectorEmail(
    copy: {
      subject: string;
      body: string;
    },
    confirmedCount: number | null,
  ) {
    const key = await mailingKey(copy);
    let sendId = pendingMail.get(key) ?? crypto.randomUUID();
    try {
      sendId = localStorage.getItem(key) ?? sendId;
      localStorage.setItem(key, sendId);
    } catch {
      // Private browsing may restrict storage. Keep retries in this tab.
    }
    pendingMail.set(key, sendId);
    const data = await request("/api/notify", notifySchema, {
      method: "POST",
      headers: { ...adminHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ email: copy, sendId, confirmedCount }),
    });
    // Only the page that shows the receipt can release this ID. A response
    // arriving after navigation must still protect a retry of the same words.
    return {
      ...data,
      acknowledge() {
        if (pendingMail.get(key) === sendId) pendingMail.delete(key);
        try {
          if (localStorage.getItem(key) === sendId)
            localStorage.removeItem(key);
        } catch {
          // The server can still recognize the previous send.
        }
      },
    };
  },
  /**
   * The email a send would deliver, including the drafted subject and body.
   * Returns null instead of throwing when the preview can't load.
   */
  async emailPreview(copy: {
    subject: string;
    body: string;
  }): Promise<{ subject: string; text: string; html: string } | null> {
    try {
      const query =
        `?subject=${encodeURIComponent(copy.subject)}` +
        `&body=${encodeURIComponent(copy.body)}`;
      const data = await request(`/api/notify${query}`, notifyStatusSchema, {
        headers: adminHeaders(),
      });
      return {
        subject: data.emailSubject,
        text: data.emailText,
        html: data.emailHtml,
      };
    } catch {
      return null;
    }
  },
  /** Everyone on the list, with whether they've unsubscribed. */
  async listContacts(): Promise<{
    total: number;
    contacts: Array<{
      email: string;
      unsubscribed: boolean;
      createdAt: string;
    }>;
  }> {
    return await request("/api/collectors?list=1", contactsSchema, {
      headers: adminHeaders(),
    });
  },
  /** Sends someone the confirm email; they join when they tap it. */
  async inviteContact(email: string): Promise<{
    already: boolean;
    emailed: boolean;
    devConfirmUrl: string;
  }> {
    const r = await request("/api/collectors", inviteSchema, {
      method: "POST",
      headers: { ...adminHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ action: "invite", email }),
    });
    return {
      already: r.already === true,
      // Older answers had no flag; only an explicit false is a failure.
      emailed: r.emailed !== false,
      devConfirmUrl: r.devConfirmUrl ?? "",
    };
  },
  /** Takes someone off the list, with no goodbye email. */
  async removeContact(email: string): Promise<void> {
    await request("/api/collectors", okSchema, {
      method: "POST",
      headers: { ...adminHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", email }),
    });
  },
  async emailSubscriberCount(): Promise<number | null> {
    try {
      const data = await request("/api/collectors", countSchema, {
        headers: adminHeaders(),
      });
      return data.total;
    } catch {
      return null;
    }
  },
};

/** Said when the paintings folder can't be listed before a save. */
export const LIST_FAILED =
  "Couldn't check your other paintings just now, so nothing was saved. Try again in a moment.";

/** Painting titles in the repo, for the duplicate-title check. Throws
 * when the folder can't be listed: saving blind could overwrite a
 * painting with the same name. */
export async function existingTitles(): Promise<{
  titles: string[];
  files: string[];
}> {
  const files = await api.listPaintingFiles();
  // Several at a time: one by one, a big collection kept her waiting on
  // the Save button.
  const md = files.filter((f) => f.endsWith(".md"));
  const titles: string[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < md.length) {
      const f = md[next];
      next += 1;
      if (f === undefined) continue;
      const content = await api.getPaintingFile(`src/content/paintings/${f}`);
      if (content === null) throw new Error(LIST_FAILED);
      const title = parsePainting(content)?.title;
      if (!title) throw new Error(LIST_FAILED);
      titles.push(title);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return { titles, files };
}

/** Use the same listing for the title check and the destination. A later
 * create at that path will fail the server's create-only check. */
export function uniqueSlug(title: string, files: string[]): string {
  const base = slugifyTitle(title);
  const taken = new Set(files);
  if (!taken.has(`${base}.md`)) return base;
  for (let n = 2; n < 100; n += 1) {
    if (!taken.has(`${base}-${n}.md`)) return `${base}-${n}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}
