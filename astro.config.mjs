// @ts-check
import { defineConfig } from "astro/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { URL } from "node:url";

// https://astro.build/config
export default defineConfig({
  // Production origin, used for absolute share and sitemap URLs.
  site: "https://barbart.ca",
  integrations: [
    {
      name: "gallery-legacy-links",
      hooks: {
        "astro:build:done": ({ dir }) => {
          // Bookmarks and printed QR codes outlive some paintings. Keep the
          // existing redirects, but send a retired destination back to the
          // gallery until the painting is restored.
          const file = new URL("_redirects", dir);
          const rules = readFileSync(file, "utf8");
          const fallback = new Set();
          for (const [, path] of rules.matchAll(
            /^\/paintings\/\S+ (\/paintings\/\S+) 301$/gm,
          )) {
            if (path && !existsSync(new URL(path.slice(1) + ".html", dir)))
              fallback.add(path + " /#collection 302");
          }
          // A permanent redirect would stick to the first title a phone
          // scanned. Rebuild temporary redirects from published work only.
          const { paintings, languages } = JSON.parse(
            readFileSync(new URL("catalog.json", dir), "utf8"),
          );
          const labels = new Map();
          for (const { labelPath, slug } of paintings) {
            if (labels.has(labelPath))
              throw new Error(`Duplicate printed label: ${labelPath}`);
            labels.set(labelPath, `${labelPath} /paintings/${slug} 302`);
            for (const code of languages) {
              const path = `/${code}${labelPath}`;
              labels.set(path, `${path} /${code}/paintings/${slug} 302`);
            }
          }
          writeFileSync(
            file,
            rules + "\n" + [...fallback, ...labels.values()].join("\n") + "\n",
          );
        },
      },
    },
  ],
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
