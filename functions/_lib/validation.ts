/** Runtime schemas for the Functions boundaries. Input is validated once at
 * the edge, and handlers use the inferred types instead of casts. */
import { z } from "zod";

/** GitHub `contents` response for a directory listing. */
const githubDirEntrySchema = z.object({ name: z.string().optional() });

export function parseGitHubDir(
  raw: unknown,
): Array<{ name?: string | undefined }> {
  if (!Array.isArray(raw)) return [];
  const entries: Array<{ name?: string | undefined }> = [];
  for (const item of raw) {
    const entry = githubDirEntrySchema.safeParse(item);
    if (entry.success) entries.push(entry.data);
  }
  return entries;
}

/** Admin commit POST body. The local content API accepts the same shape.
 * A malformed purge must fail closed, never downgrade to a plain edit. */
const commitBodySchema = z.object({
  message: z.string().catch(""),
  files: z
    .array(z.object({ path: z.unknown(), contentBase64: z.unknown() }))
    .catch([]),
  delete: z.array(z.unknown()).catch([]),
  expected: z.record(z.string(), z.string().nullable()).optional(),
  purge: z
    .object({
      automatic: z.boolean(),
      snapshots: z.record(z.string(), z.string()),
    })
    .optional(),
});

export interface CommitBody {
  message: string;
  inputs: Array<{ path: unknown; contentBase64: unknown }>;
  deletes: unknown[];
  expected: Record<string, string | null>;
  purge: z.infer<typeof commitBodySchema>["purge"];
}

export function parseCommitBody(raw: unknown): CommitBody | null {
  const result = commitBodySchema.safeParse(raw);
  if (!result.success) return null;
  return {
    message: result.data.message,
    inputs: result.data.files,
    deletes: result.data.delete,
    expected: result.data.expected ?? {},
    purge: result.data.purge,
  };
}

/** Permanent addresses shared by printed labels and painting emails. */
export const LABEL_PATH = /^\/q\/[a-f0-9]{16}$/;

/** /catalog.json, built from the paintings collection. Malformed rows are
 * dropped, so a bad entry can't be bought. */
const catalogItemSchema = z.object({
  slug: z.string(),
  title: z.string(),
  priceCents: z.number().int().positive(),
  sold: z.boolean(),
  print: z.boolean().optional(),
  file: z.string(),
  labelPath: z.string().optional(),
  uploaded: z.boolean().optional(),
  /** The share copy's built path; older builds have none. */
  image: z.string().default(""),
  announcementId: z.string().optional(),
  /** Her description and when it was added, for the writing helper. */
  description: z.string().default(""),
  added: z.string().default(""),
  aliases: z.array(z.string()).default([]),
  reusedSlugs: z.array(z.string()).default([]),
});

export type CatalogItem = z.infer<typeof catalogItemSchema>;

// A missing painting is a permanent rejection for a saved inquiry. Only
// draw that conclusion from a complete catalog, including a real empty one.
const completeCatalog = z.object({ paintings: z.array(catalogItemSchema) });

export function parseCompleteCatalog(raw: unknown): CatalogItem[] | null {
  const result = completeCatalog.safeParse(raw);
  return result.success ? result.data.paintings : null;
}

export function parseCatalog(raw: unknown): CatalogItem[] {
  const list = z.object({ paintings: z.array(z.unknown()) }).safeParse(raw);
  if (!list.success) return [];
  const items: CatalogItem[] = [];
  for (const row of list.data.paintings) {
    const item = catalogItemSchema.safeParse(row);
    if (item.success) items.push(item.data);
  }
  return items;
}

/** The languages the build made pages for, from /catalog.json. */
export function parseCatalogLanguages(raw: unknown): string[] {
  const r = z.object({ languages: z.array(z.string()) }).safeParse(raw);
  return r.success ? r.data.languages : [];
}

/** Checkout POST body from a painting page. */
const checkoutBodySchema = z.object({
  slug: z.string().max(200),
  labelPath: z.string().regex(LABEL_PATH).optional(),
  title: z.string().max(200),
  priceCents: z.number(),
  locale: z.string().max(16).optional(),
});

export type CheckoutBody = z.infer<typeof checkoutBodySchema>;

export function parseCheckoutBody(raw: unknown): CheckoutBody | null {
  const result = checkoutBodySchema.safeParse(raw);
  return result.success ? result.data : null;
}

const addressSchema = z
  .object({
    line1: z.string().nullish(),
    line2: z.string().nullish(),
    city: z.string().nullish(),
    state: z.string().nullish(),
    postal_code: z.string().nullish(),
    country: z.string().nullish(),
  })
  .nullish();

/** The parts of a Stripe Checkout Session event the webhook reads. */
const stripeEventSchema = z.object({
  id: z.string(),
  type: z.string(),
  data: z.object({
    object: z.object({
      id: z.string(),
      payment_status: z.string().nullish(),
      amount_total: z.number().nullish(),
      currency: z.string().nullish(),
      livemode: z.boolean().nullish(),
      metadata: z.record(z.string(), z.string()).nullish(),
      total_details: z.object({ amount_tax: z.number().nullish() }).nullish(),
      customer_details: z
        .object({
          name: z.string().nullish(),
          email: z.string().nullish(),
          phone: z.string().nullish(),
          address: addressSchema,
        })
        .nullish(),
      collected_information: z
        .object({
          shipping_details: z
            .object({ name: z.string().nullish(), address: addressSchema })
            .nullish(),
        })
        .nullish(),
      // Where webhooks on Stripe API versions before 2025-03-31 put it.
      shipping_details: z
        .object({ name: z.string().nullish(), address: addressSchema })
        .nullish(),
    }),
  }),
});

export type StripeEvent = z.infer<typeof stripeEventSchema>;
export type StripeAddress = z.infer<typeof addressSchema>;

export function parseStripeEvent(raw: unknown): StripeEvent | null {
  const result = stripeEventSchema.safeParse(raw);
  return result.success ? result.data : null;
}
