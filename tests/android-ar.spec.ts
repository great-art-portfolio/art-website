import sharp from "sharp";
import { expect, test } from "@playwright/test";

/**
 * Android tries Scene Viewer first, with WebXR if the Google app closes.
 * Firefox and phones without immersive AR have a local wall preview.
 */

test.use({
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; SM-S921W) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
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
  await expect(page.locator("#wall-open")).toBeVisible();
  await expect(page.locator(".ar-quick-look")).toBeHidden();
  // three.js would pick WebXR Layers, which Kiwi lists but can't run.
  const layers = await page.evaluate(() =>
    typeof XRWebGLBinding === "undefined"
      ? "no binding"
      : "createProjectionLayer" in XRWebGLBinding.prototype,
  );
  expect(layers, "projection layers hidden").not.toBe(true);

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

test.describe("Android Firefox", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Android 16; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0",
    isMobile: false,
  });

  test("a wall photo works in Firefox after camera refusal, in the same language", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined });
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: () =>
            Promise.reject(new DOMException("Denied", "NotAllowedError")),
        },
      });
    });
    await page.goto("/fr/paintings/night-reeds#ar-mount");
    await expect(page.locator('a[href^="intent:"]')).toHaveCount(0);
    await expect(page.locator("#ar-stage button.ar-button")).toBeHidden();
    await page.getByRole("button", { name: "Aperçu avec la caméra" }).click();
    await expect(page.locator("#wall-message")).toContainText(
      "Caméra indisponible",
    );
    const chooser = page.waitForEvent("filechooser");
    await page.locator("#wall-replace").click();
    await (await chooser).setFiles("public/rooms/living-room-1000.webp");
    const art = page.locator("#wall-art");
    await expect(art).toBeVisible();
    const before = await art.boundingBox();
    if (!before) throw new Error("Painting missing");
    await page.locator("#wall-size").fill("65");
    await expect
      .poll(async () => (await art.boundingBox())?.width)
      .toBeGreaterThan(before.width);
    const resized = await art.boundingBox();
    if (!resized) throw new Error("Resized painting missing");
    await page.mouse.move(before.x + 10, before.y + 10);
    await page.mouse.down();
    await page.mouse.move(before.x + 45, before.y + 10, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(async () => (await art.boundingBox())?.x)
      .toBeGreaterThan(resized.x + 20);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Enregistrer l’aperçu" }).click();
    const preview = sharp(await (await download).path());
    const wall = sharp("public/rooms/living-room-1000.webp");
    const { width, height } = await wall.metadata();
    // No letterboxing, and the painting is present at its new position.
    expect(await preview.metadata()).toMatchObject({
      format: "jpeg",
      width,
      height,
    });
    const box = await art.boundingBox();
    const view = await page.locator("#wall-view").boundingBox();
    if (!box || !view) throw new Error("Missing wall preview");
    const scale = width / view.width;
    const region = {
      left: Math.round((box.x + box.width / 2 - view.x) * scale) - 30,
      top:
        Math.round(
          (box.y + box.height / 2 - view.y - view.height / 2) * scale +
            height / 2,
        ) - 30,
      width: 60,
      height: 60,
    };
    const pixels = async (img: typeof preview) =>
      img.extract(region).removeAlpha().raw().toBuffer();
    const [room, composite] = await Promise.all([
      pixels(wall),
      pixels(preview),
    ]);
    expect(
      room.reduce((sum, v, i) => sum + Math.abs(v - (composite[i] ?? v)), 0) /
        room.length,
    ).toBeGreaterThan(10);
    await page.locator("#wall-close").click();
    await expect(page.locator("#wall-still")).not.toHaveAttribute("src", /.+/);
    await expect(page).toHaveURL(/fr\/paintings\/night-reeds/);
  });
});

test.describe("Android Chrome 159", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36",
  });

  test("without WebXR the camera preview releases every track on close", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "xr", { value: undefined });
      Object.defineProperty(navigator, "canShare", { value: () => true });
      Object.defineProperty(navigator, "share", {
        value: async ({ files }: ShareData) => {
          const file = files?.[0];
          if (!file || !file.size) throw new Error("No file");
          const bitmap = await createImageBitmap(file);
          document.body.dataset.preview = [
            files?.length,
            file.type,
            bitmap.height > bitmap.width,
          ].join();
          bitmap.close();
          throw new DOMException("Cancelled", "AbortError");
        },
      });
    });
    await page.goto("/paintings/night-reeds#ar-mount");
    // Simulate the hand-off and immediate return without launching an app.
    const native = page.locator("#ar-stage button.ar-button");
    await expect(native).toBeVisible({ timeout: 20_000 });
    await native.evaluate((button: HTMLButtonElement) => {
      button.addEventListener("click", (e) => e.stopPropagation(), {
        once: true,
      });
      button.click();
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    await expect(native).toBeHidden();
    const video = page.locator("#wall-feed");
    await expect(video).toHaveJSProperty("srcObject", null);
    await page.locator("#wall-open").click();
    await expect(page.locator("#wall-art")).toBeVisible();
    const downloads: string[] = [];
    page.on("download", (file) => downloads.push(file.suggestedFilename()));
    await page.getByRole("button", { name: "Share preview" }).click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-preview",
      "1,image/jpeg,true",
    );
    await expect(page.locator("#wall-share")).toBeEnabled();
    expect(downloads).toEqual([]);
    const feed = await video.evaluateHandle(
      (el: HTMLVideoElement) => el.srcObject,
    );
    await page.locator("#wall-close").click();
    await expect(page.locator("#wall-camera")).toBeHidden();
    expect(
      await feed.evaluate(
        (stream) =>
          stream instanceof MediaStream &&
          stream.getTracks().map((t) => [t.kind, t.readyState]),
      ),
    ).toEqual([["video", "ended"]]);
    await expect(video).toHaveJSProperty("srcObject", null);

    // Also release a late permission grant after closing the dialog.
    const late = await page.evaluateHandle(() => {
      const feed = document.createElement("canvas").captureStream();
      navigator.mediaDevices.getUserMedia = () =>
        new Promise((resolve) =>
          window.addEventListener("grant", () => resolve(feed), { once: true }),
        );
      return feed.getVideoTracks()[0];
    });
    await page.locator("#wall-open").click();
    await page.locator("#wall-close").click();
    await page.evaluate(() => window.dispatchEvent(new Event("grant")));
    await expect
      .poll(() => late.evaluate((track) => track?.readyState))
      .toBe("ended");
    await expect(video).toHaveJSProperty("srcObject", null);
  });

  test("after Google returns early, a supported phone can still launch WebXR", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("wallAr.googleOut", "1");
      Object.defineProperty(navigator, "xr", {
        value: {
          isSessionSupported: () => Promise.resolve(true),
          requestSession: (mode: string) => {
            document.body.dataset.requested = mode;
            return Promise.reject(
              new DOMException("Denied", "NotAllowedError"),
            );
          },
        },
      });
    });
    await page.goto("/paintings/night-reeds#ar-mount");
    const fallback = page.locator("#ar-stage button.ar-button");
    await expect(fallback).toHaveText("Try again with fallback", {
      timeout: 20_000,
    });
    await expect(page.locator("#ar-stage model-viewer")).toHaveAttribute(
      "ar-modes",
      "scene-viewer webxr quick-look",
    );
    await fallback.click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-requested",
      "immersive-ar",
    );
    await expect(page.locator("#wall-open")).toBeVisible();
  });

  test("closing AR while the painting downloads dismisses the overlay immediately", async ({
    page,
  }) => {
    // A session with no frames is enough to reach the wait for the model.
    await page.addInitScript(() => {
      sessionStorage.setItem("wallAr.googleOut", "1");
      Object.defineProperty(
        WebGL2RenderingContext.prototype,
        "makeXRCompatible",
        {
          value: () => Promise.resolve(),
        },
      );
      Object.defineProperty(window, "XRWebGLLayer", {
        value: class {
          framebufferWidth = 360;
          framebufferHeight = 720;
        },
      });
      class Session extends EventTarget {
        updateRenderState() {}
        requestReferenceSpace() {
          return Promise.resolve({});
        }
        requestAnimationFrame() {
          return 1;
        }
        cancelAnimationFrame() {}
        requestHitTestSource() {
          document.body.dataset.tracking = "ready";
          return Promise.resolve({ cancel() {} });
        }
        end() {
          this.dispatchEvent(new Event("end"));
          return Promise.resolve();
        }
      }
      Object.defineProperty(navigator, "xr", {
        value: {
          isSessionSupported: () => Promise.resolve(true),
          requestSession: () => Promise.resolve(new Session()),
        },
      });
    });
    await page.goto("/paintings/night-reeds#ar-mount");
    await expect(page.locator("#ar-stage")).toHaveAttribute(
      "data-state",
      "ready",
      { timeout: 20_000 },
    );
    // Hold only the AR download. The page's own model is already visible.
    let release: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/*.glb*", async (route) => {
      await pending;
      await route.continue();
    });
    const fallback = page.locator("#ar-stage button.ar-button");
    try {
      await Promise.all([page.waitForRequest("**/*.glb*"), fallback.click()]);
      await expect(page.locator("body")).toHaveAttribute(
        "data-tracking",
        "ready",
      );
      const overlay = page.locator("body > div:has(.wall-ar-phone)");
      await overlay.locator("button").click();
      await expect(overlay).toHaveCount(0);
      await expect(fallback).toBeVisible();
    } finally {
      release();
    }
  });
});

// Block the worker so it cannot satisfy the simulated outage from cache.
test.describe("wall photo recovery", () => {
  test.use({ serviceWorkers: "block" });
  test("a broken painting falls back to WebP or retries without losing the wall photo", async ({
    page,
  }) => {
    await page.route("**/*.avif", (route) => route.abort());
    await page.goto("/paintings/night-reeds");
    const image = page.locator("#photo-wrap picture img");
    await expect
      .poll(() =>
        image.evaluate(
          (img: HTMLImageElement) => img.naturalWidth && img.currentSrc,
        ),
      )
      .toMatch(/\.webp$/);
    const webp = "**/_astro/*.webp*";
    await page.route(webp, (route) => route.abort());
    await page.reload();
    await expect(page.locator("#photo-error")).toBeVisible();
    await page
      .locator("#wall-file")
      .setInputFiles("public/rooms/living-room-1000.webp");
    const retry = page.locator("#wall-retry");
    await expect(retry).toBeVisible();
    await expect(page.locator("#wall-art")).toBeHidden();
    await expect(page.locator("#wall-share")).toBeHidden();
    await expect(page.locator("#wall-size")).toBeDisabled();
    const original = await page.locator("#wall-still").getAttribute("src");
    await page.unroute(webp);
    await retry.click();
    await expect(page.locator("#wall-art")).toBeVisible();
    await expect(page.locator("#wall-size")).toBeEnabled();
    await expect(page.locator("#wall-share")).toBeVisible();
    await expect(page.locator("#wall-still")).toHaveAttribute(
      "src",
      original ?? "",
    );
    await page.locator("#wall-close").click();
    await page.locator("#photo-error button").click();
    await expect(page.locator("#photo-error")).toBeHidden();
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  });
});
