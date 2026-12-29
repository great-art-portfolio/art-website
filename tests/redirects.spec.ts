import { expect, test } from "@playwright/test";

/**
 * Old dimension-based painting URLs redirect to the title slugs, so existing
 * bookmarks and shared links still work.
 */
const redirects: Array<[string, string]> = [
  ["/paintings/1943x1967", "/paintings/first-thaw"],
  ["/paintings/2122x2118", "/paintings/night-reeds"],
  ["/paintings/2510x2478", "/paintings/indigo-tide"],
  ["/paintings/2769x2745", "/paintings/shoreline"],
  ["/paintings/IMG_5667", "/paintings/prairie-moon"],
  ["/admin/views", "/admin/metrics"],
];

test("legacy painting and studio links redirect permanently", async ({
  request,
}) => {
  for (const [from, to] of redirects) {
    const res = await request.get(from, { maxRedirects: 0 });
    expect([301, 308], from).toContain(res.status());
    expect(
      new URL(res.headers()["location"] ?? "", res.url()).pathname,
      from,
    ).toBe(to);
  }
});

test("painting links answer directly, with no slash redirect", async ({
  request,
}) => {
  // Cards and shares use /paintings/x. Built as folders,
  // every one of them bounced through a 308 to /paintings/x/.
  for (const path of ["/paintings/first-thaw", "/privacy", "/offline"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(200);
  }
  for (const prefix of ["", "/fr"]) {
    const res = await request.get(prefix + "/q/178ab337a2010fed", {
      maxRedirects: 0,
    });
    expect(res.status()).toBe(302);
    expect(new URL(res.headers()["location"] ?? "", res.url()).pathname).toBe(
      prefix + "/paintings/first-thaw",
    );
    // Printed cards outlive some paintings. Retired labels mustn't
    // reveal a title or send visitors to a different painting.
    const retired = await request.get(prefix + "/q/0000000000000000", {
      maxRedirects: 0,
    });
    expect(retired.status()).toBe(302);
    const target = new URL(retired.headers()["location"] ?? "", retired.url());
    expect(target.pathname + target.hash).toBe((prefix || "/") + "#collection");
  }
});
