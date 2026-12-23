// @ts-check
import { defineConfig } from "astro/config";

// https://astro.build/config
export default defineConfig({
  // Production origin, used for absolute share and sitemap URLs.
  site: "https://barbart.ca",
  // Pages are built as name.html, so Cloudflare serves /paintings/x
  // directly. As folders it answered every link, QR code, and share with
  // a redirect to /paintings/x/, and the canonical pointed at the redirect.
  build: { format: "file" },
  trailingSlash: "never",
  // Astro keys its build cache by image URL, which doesn't include the
  // encoder effort. Refresh the build copies while letting visitors keep
  // the same paintings they already have cached.
  cacheDir: "./node_modules/.astro/avif-v2",
  image: {
    // The stock sharp service drops embedded ICC profiles, and most painting
    // photos are Display P3. This one keeps them.
    service: { entrypoint: "./src/lib/image-service.ts" },
  },
  vite: {
    optimizeDeps: {
      // qrcode-generator's ESM build makes the dev pre-bundler return 504s.
      // Serve it unbundled in dev. The production build is unaffected.
      exclude: ["qrcode-generator"],
    },
    server: {
      // For `pnpm dev:studio`: the local content API serves /api/* from the
      // working tree. This only affects the dev server. With the API
      // stopped, the client falls back to practice mode.
      proxy: {
        "/api": "http://127.0.0.1:4333",
      },
    },
  },
});
