import { getCollection, type CollectionEntry } from "astro:content";
import { pickFeatured } from "./gallery-layout";
import { paintingAddresses } from "./painting-edit";
import { compareGalleryOrder, isPublished, slugifyTitle } from "./site";

/** Published paintings for the public pages, split and sorted the same
 * way everywhere. Astro-only: node tests can't load astro:content. */
export type Painting = CollectionEntry<"paintings">;

const byGalleryOrder = (a: Painting, b: Painting): number =>
  compareGalleryOrder(
    { order: a.data.order ?? null, title: a.data.title },
    { order: b.data.order ?? null, title: b.data.title },
  );

async function published() {
  return (await getCollection("paintings")).filter((p) => isPublished(p.data));
}

/** The catalog, English pages and translations use the same addresses. */
export async function publishedLinks() {
  const paintings = await published();
  return paintingAddresses(
    paintings.map((painting) => ({
      painting,
      slug: slugifyTitle(painting.data.title),
      slugHistory: painting.data.slugHistory,
    })),
  );
}

export async function paintingPaths() {
  return (await publishedLinks()).flatMap(({ painting, slug, aliases }) =>
    [slug, ...aliases].map((id) => ({ params: { id }, props: { painting } })),
  );
}

export async function publicPaintings(): Promise<{
  available: Painting[];
  sold: Painting[];
  /** The newest available painting, hung beside the homepage headline. */
  featured: Painting | undefined;
}> {
  const paintings = await published();
  // Sorted by the /admin drag order (`order:`), then alphabetically.
  const available = paintings.filter((p) => !p.data.sold).sort(byGalleryOrder);
  const sold = paintings.filter((p) => p.data.sold).sort(byGalleryOrder);
  const featured = available[pickFeatured(available.map((p) => p.data))];
  return { available, sold, featured };
}
