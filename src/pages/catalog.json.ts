import type { APIRoute } from "astro";
import { publishedLinks } from "../lib/collection";
import { getImage } from "astro:assets";
import { SHARE_IMAGE } from "../lib/share-image";
import { paintingLabelPath } from "../lib/painting-label";
import { ENABLED } from "../i18n";

// What checkout trusts: each published painting's title, price, and sold
// state as of this build. /api/checkout reads it through the static assets
// binding, so a browser can't name its own price. `file` is the .md the
// payment webhook marks sold. `image` is the share copy the new-painting
// email shows, through /api/painting-image. Descriptions and dates teach
// the writing helper her voice (they're on the public pages anyway).
export const GET: APIRoute = async () => {
  const paintings = await publishedLinks();
  const items = await Promise.all(
    paintings.map(async ({ painting: p, slug, aliases, reusedSlugs }) => {
      return {
        slug,
        title: p.data.title,
        priceCents: Math.round(p.data.price * 100),
        sold: p.data.sold,
        print: p.data.print === true,
        file: p.filePath ?? "",
        labelPath: await paintingLabelPath(p.filePath ?? p.id, p.data.uploadId),
        uploaded: !!p.data.uploadId,
        announcementId: p.data.announcementId,
        image: (await getImage({ src: p.data.image, ...SHARE_IMAGE })).src,
        description: (p.body ?? "").trim(),
        added: p.data.dateAdded.toISOString().slice(0, 10),
        aliases,
        reusedSlugs,
      };
    }),
  );
  // The languages this build has pages for, so Functions only link there.
  return new Response(
    JSON.stringify({ paintings: items, languages: ENABLED }),
    {
      headers: { "content-type": "application/json" },
    },
  );
};
