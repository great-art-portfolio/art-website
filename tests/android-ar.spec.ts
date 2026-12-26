import { expect, test } from "@playwright/test";

/**
 * Android tries Scene Viewer first, with WebXR if the Google app closes.
 * Firefox on Android has neither and needs a way to reach Chrome.
 */

test.use({
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; SM-S921W) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});

test("Android buyer gets Google's viewer first, WebXR behind it", async ({
  page,
}) => {
  await page.goto("/paintings/night-reeds#ar-mount");
  const viewer = page.locator("#ar-stage model-viewer");
  await expect(page.locator("#ar-stage")).toHaveAttribute(
    "data-state",
    "ready",
    {
      timeout: 30_000,
    },
  );
  await expect(viewer).toHaveAttribute(
    "ar-modes",
    "scene-viewer webxr quick-look",
  );
  await expect(viewer).toHaveAttribute("ar-placement", "wall");
  await expect(viewer).toHaveCSS("height", "360px");
  await expect(viewer).toHaveJSProperty("cameraOrbit", "-25deg 85deg 100%");
  const target = await page.evaluate(
    () => document.querySelector("model-viewer")?.cameraTarget,
  );
  expect(target).toMatch(/^auto -[\d.]+m auto$/);
  await page.locator("#ar-front").click();
  await expect(viewer).toHaveJSProperty("cameraOrbit", "0deg 90deg 100%");
  await page.locator("#ar-reset").click();
  await expect(viewer).toHaveJSProperty("cameraOrbit", "-25deg 85deg 100%");
  await expect(viewer).toHaveJSProperty("cameraTarget", target);
  await expect(
    page.getByRole("button", { name: "View on your wall" }),
  ).toBeInViewport();
  await expect(page.locator("a.ar-chrome")).toBeHidden();
  await expect(page.locator(".ar-quick-look")).toBeHidden();
  // three.js would pick WebXR Layers, which Kiwi lists but can't run.
  const layers = await page.evaluate(() =>
    typeof XRWebGLBinding === "undefined"
      ? "no binding"
      : "createProjectionLayer" in XRWebGLBinding.prototype,
  );
  expect(layers, "projection layers hidden").not.toBe(true);
});

test.describe("Android Firefox", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0",
  });

  test("shows a Chrome link straight to the same painting and language", async ({
    page,
  }) => {
    await page.goto("/fr/paintings/night-reeds?utm_source=test");
    await page.locator("#ar-mount").scrollIntoViewIfNeeded();
    const link = page.getByRole("link", { name: "Ouvrir dans Chrome" });
    await expect(link).toBeInViewport({ timeout: 30_000 });
    const { host } = new URL(page.url());
    await expect(link).toHaveAttribute(
      "href",
      `intent://${host}/fr/paintings/night-reeds#ar-mount#Intent;scheme=http;package=com.android.chrome;action=android.intent.action.VIEW;end;`,
    );
    await expect(page.locator("p.ar-chrome")).toBeVisible();
    await expect(page.locator(".ar-intro-touch")).toBeHidden();
    await expect(page.locator("button.ar-button")).toBeHidden();
    await expect(page.locator("#ar-front")).toBeVisible();
  });
});

test("Android buyer is told when the wall view fails", async ({ page }) => {
  await page.goto("/paintings/night-reeds");
  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  const viewer = page.locator("#ar-stage model-viewer");
  await expect(viewer).toBeAttached({ timeout: 20000 });
  const status = page.locator("#ar-status");
  await expect(status).not.toHaveClass(/show/);
  await viewer.evaluate((el) =>
    el.dispatchEvent(
      new CustomEvent("ar-status", { detail: { status: "failed" } }),
    ),
  );
  await expect(status).toHaveClass(/show/);
  await expect(status).toHaveText(
    "The wall view didn't open. Please try again.",
  );
});

test("after Google's viewer bounced, later pages label the button for ours", async ({
  page,
}) => {
  // An AR-capable phone, earlier in a visit where Google's viewer bounced.
  await page.addInitScript(() => {
    sessionStorage.setItem("wallAr.googleOut", "1");
    Object.defineProperty(navigator, "xr", {
      value: { isSessionSupported: () => Promise.resolve(true) },
      configurable: true,
    });
  });
  await page.goto("/paintings/night-reeds");
  await page.locator("#ar-mount").scrollIntoViewIfNeeded();
  await expect(page.locator("#ar-stage button.ar-button")).toHaveText(
    "Try again with fallback",
    { timeout: 20000 },
  );
});
