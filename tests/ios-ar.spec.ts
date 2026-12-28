import { expect, test } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";

/**
 * On an iPhone user agent the buyer page hands Quick Look a USDZ file.
 * Advertise Quick Look support in Chromium so we can inspect the actual
 * link model-viewer launches, then validate its served scene.
 */

test.use({
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) " +
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 " +
    "Mobile/15E148 Safari/604.1",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});

test("iPhone buyer gets a valid Quick Look USDZ handoff", async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    const supports = DOMTokenList.prototype.supports;
    DOMTokenList.prototype.supports = function (token) {
      return token === "ar" || supports.call(this, token);
    };
  });
  await page.goto("/paintings/night-reeds");

  const main = page.locator("#main");
  const usdz = (await main.getAttribute("data-usdz")) ?? "";
  expect(usdz, "data-usdz handoff").toMatch(
    /^\/models\/.+\.usdz\?v=[a-f0-9]{12}$/,
  );

  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  const viewer = page.locator("#ar-stage model-viewer");
  // The slot exists while the stage is still transparent and inert.
  await expect(page.locator("#ar-stage")).toHaveAttribute(
    "data-state",
    "ready",
    {
      timeout: 30_000,
    },
  );
  await expect(viewer).toHaveAttribute("ios-src", usdz);
  await expect(viewer).toHaveAttribute("ar-placement", "wall");
  await expect(viewer).toHaveAttribute("ar-scale", "fixed");
  const modes = (await viewer.getAttribute("ar-modes")) ?? "";
  expect(modes, "quick-look in ar-modes").toContain("quick-look");
  await expect(page.locator(".ar-quick-look")).toBeVisible();
  await viewer.evaluate((el) => {
    el.shadowRoot?.addEventListener("click", (event) => {
      const link = event.target;
      if (link instanceof HTMLAnchorElement && link.rel === "ar") {
        event.preventDefault();
        el.setAttribute("data-launched", link.href);
      }
    });
  });
  await page.getByRole("button", { name: "View on your wall" }).click();
  const href = new URL(usdz + "#allowsContentScaling=0", page.url()).href;
  await expect(viewer).toHaveAttribute("data-launched", href);
  const res = await request.get(href);
  expect(res.status(), `${usdz} serves`).toBe(200);
  const scene = unzipSync(await res.body())["model.usda"];
  if (!scene) throw new Error("Missing Quick Look scene");
  expect(strFromU8(scene)).not.toMatch(
    /preliminary:(?:anchoring|planeAnchoring):/,
  );
});
