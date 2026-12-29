/** Runtime schemas for JSON boundaries. Parsers return null or skip bad rows
 * instead of throwing. Types come from `z.infer` so they match the checks. */
import { z } from "zod/mini";

/**
 * One `#local-collection` row as admin.astro bakes it. Dimensions are numbers
 * or null, not the display strings the dashboard edits.
 */
const bakedRowSchema = z.object({
  slug: z.string().check(z.minLength(1)),
  slugHistory: z.optional(z.string()),
  title: z.string().check(z.minLength(1)),
  medium: z._default(z.string(), ""),
  price: z.number(),
  sold: z.boolean(),
  alt: z.string(),
  description: z.string(),
  widthIn: z.nullable(z.number()),
  heightIn: z.nullable(z.number()),
  depthIn: z.nullable(z.number()),
  draft: z.boolean(),
  /** Scheduled publish date ("YYYY-MM-DD", "" when none). */
  publishOn: z.string(),
  trash: z.boolean(),
  trashedAt: z.string(),
  image: z.string(),
  order: z.nullable(z.int()),
  mdPath: z.string().check(z.minLength(1)),
  uploadId: z._default(z.string(), ""),
  photoVersion: z._default(z.string(), ""),
  views: z.number(),
});

export type BakedRow = z.infer<typeof bakedRowSchema>;

/**
 * Parses a row list such as the baked collection or stats seed. Invalid rows
 * are dropped so one bad painting doesn't blank the page. Returns null only
 * when the payload isn't a list, so callers reach their error branches.
 */
function parseRowList<T>(
  text: string,
  rowSchema: z.ZodMiniType<T>,
): T[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (!Array.isArray(raw)) return null;
  const rows: T[] = [];
  for (const item of raw) {
    const row = rowSchema.safeParse(item);
    if (row.success) rows.push(row.data);
  }
  return rows;
}

/** Parses the collection baked by admin.astro. */
export function parseBakedCollection(text: string): BakedRow[] | null {
  return parseRowList(text, bakedRowSchema);
}

/**
 * One `#stats-seed` row as views.astro bakes it. Counts load client-side from
 * the analytics API.
 */
const statsSeedSchema = z.object({
  slug: z.string().check(z.minLength(1)),
  slugHistory: z.optional(z.string()),
  title: z.string().check(z.minLength(1)),
  sold: z.boolean(),
  draft: z.boolean(),
  /** Painting photo shown beside its stats. */
  image: z.string(),
});

export type StatsSeedRow = z.infer<typeof statsSeedSchema>;

/** Parses the stats seed baked by views.astro. */
export function parseStatsSeed(text: string): StatsSeedRow[] | null {
  return parseRowList(text, statsSeedSchema);
}

/** A painting in the dev practice overlay. Dimensions are display strings. */
const practicePaintingSchema = z.object({
  slug: z.string().check(z.minLength(1)),
  title: z.string(),
  price: z.number(),
  sold: z.boolean(),
  alt: z.string(),
  description: z.string(),
  widthIn: z.string(),
  heightIn: z.string(),
  depthIn: z.string(),
  medium: z.string(),
  draft: z.boolean(),
  /** Scheduled publish date. Overlays saved before this field existed omit
   * it. */
  publishOn: z._default(z.optional(z.string()), ""),
  /** Gallery position while practicing; absent means unordered. */
  order: z.optional(z.nullable(z.int())),
});

export type PracticePainting = z.infer<typeof practicePaintingSchema>;

const practiceOverlaySchema = z.object({
  upserts: z.record(z.string(), practicePaintingSchema),
  deletes: z.array(z.string()),
});

export type PracticeOverlay = z.infer<typeof practiceOverlaySchema>;

/** Validates a loaded practice overlay. Invalid data returns null. */
export function parsePracticeOverlay(raw: unknown): PracticeOverlay | null {
  const result = practiceOverlaySchema.safeParse(raw);
  return result.success ? result.data : null;
}

/** Dev banner preview kept in this browser. */
const bannerPreviewSchema = z.object({
  text: z.string().check(z.minLength(1), z.maxLength(280)),
  starts: z.optional(z.string()),
  expires: z.optional(z.nullable(z.string())),
});

export type BannerPreview = z.infer<typeof bannerPreviewSchema>;

/** Validates a stored banner preview. Invalid data returns null. */
export function parseBannerPreview(raw: unknown): BannerPreview | null {
  const result = bannerPreviewSchema.safeParse(raw);
  if (!result.success) return null;
  return {
    text: result.data.text,
    ...(result.data.starts ? { starts: result.data.starts } : {}),
    expires: result.data.expires ?? null,
  };
}

// API responses, one schema per endpoint, so a field renamed in Functions
// fails validation instead of arriving as `undefined`.

export const announcementSchema = z.object({ announcement: z.string() });

export const paintingFileSchema = z.object({ content: z.string() });

export const paintingFilesSchema = z.object({
  files: z.array(z.string()),
  /** The site's GitHub key's last day, "YYYY-MM-DD", when it expires. */
  keyExpires: z.optional(z.nullable(z.string())),
});

export const statusSchema = z.object({
  stripe: z.boolean(),
  shippo: z.boolean(),
  socialPost: z.boolean(),
  email: z.boolean(),
  push: z.boolean(),
  turnstileSiteKey: z.optional(z.string()),
});

/** The Metrics page: visits over time and where they come from. */
export const metricsSchema = z.object({
  days: z.array(
    z.object({ date: z.string(), visits: z.number(), views: z.number() }),
  ),
  visits: z.number(),
  views: z.number(),
  visitsBefore: z.number(),
  paintings: z.array(z.object({ slug: z.string(), views: z.number() })),
  sources: z.array(z.object({ name: z.string(), visits: z.number() })),
  places: z.array(z.object({ code: z.string(), visits: z.number() })),
  devices: z.array(
    z.object({
      kind: z.enum(["phone", "computer", "tablet"]),
      visits: z.number(),
    }),
  ),
});
export type SiteMetrics = z.infer<typeof metricsSchema>;

export const viewsSchema = z.object({
  views: z.array(z.object({ slug: z.string(), views: z.number() })),
  metrics: z.optional(metricsSchema),
  unconfigured: z.optional(z.boolean()),
});

export const notifySchema = z.object({
  emailed: z.boolean(),
  emailTotal: z.number(),
  repeat: z.optional(z.boolean()),
  /** The send was tried and didn't go out. */
  failed: z._default(z.boolean(), false),
});

/** Admin: everyone on the email list, for the studio's list page. */
export const contactsSchema = z.object({
  total: z.number(),
  contacts: z.array(
    z.object({
      email: z.string(),
      unsubscribed: z.boolean(),
      createdAt: z.string(),
    }),
  ),
});

/** A plain { ok } answer. */
export const okSchema = z.object({ ok: z.boolean() });

/** Admin: the list page's invite answer. */
export const inviteSchema = z.object({
  ok: z.boolean(),
  emailed: z.optional(z.boolean()),
  already: z.optional(z.boolean()),
  devConfirmUrl: z.optional(z.string()),
});

/** Admin: how many people are on the email list. */
export const countSchema = z.object({ total: z.number() });

/** Admin: the email a send would deliver. */
export const notifyStatusSchema = z.object({
  emailSubject: z.string(),
  emailText: z.string(),
  emailHtml: z.string(),
});

/** Writing helper: whether it's set up, and its ideas for one painting. */
export const suggestEnabledSchema = z.object({ enabled: z.boolean() });
export const suggestionSchema = z.object({
  titles: z.array(z.string()),
  description: z.string(),
  alt: z.string(),
});

export const localBackendSchema = z.object({ local: z.optional(z.unknown()) });

/** Commit POST response, the same from Pages and the local content API. */
export const commitSchema = z.object({
  ok: z.literal(true),
  commit: z.string(),
});
