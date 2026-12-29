import { SITE_URL } from "./site";

/** Social share caption for a painting room. It's rebuilt from the fields
 * until edited by hand. */

export interface ShareCaptionInput {
  /** Preview title ("Untitled" when the field is empty). */
  title: string;
  /** Preview price line ("$140 CAD"), or null without a price. */
  priceLabel: string | null;
  sold: boolean;
  /** Preview meta line ("Oil on canvas · 24 × 36 in"), or "" when empty. */
  meta: string;
  /** Permanent address, or "" when the page isn't live yet. */
  labelPath: string;
}

/** Two lines: what the painting is and where to see it. */
export function buildShareCaption(input: ShareCaptionInput): string {
  const title = input.title === "" ? "Untitled" : input.title;
  const head = [
    input.sold ? `Sold — “${title}”` : `New in the gallery: “${title}”`,
  ];
  if (input.meta !== "") head.push(input.meta);
  if (!input.sold && input.priceLabel !== null) head.push(input.priceLabel);
  const lines = [head.join(" — ")];
  if (input.labelPath !== "") lines.push(SITE_URL + input.labelPath);
  return lines.join("\n");
}
