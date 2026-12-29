// Decimal rounding handles half cents such as 1.005 before conversion
// to integer cents. Binary multiplication alone can round them down.
const decimalPrice = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function dollarsToCents(dollars: number): number | null {
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  const cents = Number(decimalPrice.format(dollars).replace(".", ""));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** "$140 CAD": the painting page and share text, where the currency
 * matters to a buyer outside Canada. Takes integer cents. */
export function formatPriceCAD(priceCents: number): string {
  return `${formatPriceShort(priceCents / 100)} CAD`;
}

/** Short price for gallery captions: "$140", "$1,250", or "$140.50" when
 * there are cents. Takes dollars, as painting frontmatter stores them. */
export function formatPriceShort(dollars: number): string {
  const whole = Number.isInteger(dollars);
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(dollars);
}
