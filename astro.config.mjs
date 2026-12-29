// @ts-check
import { defineConfig } from "astro/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { URL } from "node:url";

// A first visit may be a QR scan. Cache the homepage's styles and static
// script dependencies with its HTML, without preloading every painting.
/** @type {Map<string, string[]>} */
const imports = new Map();

// https://astro.build/config
export default defineConfig({
  // Production origin, used for absolute share and sitemap URLs.
  site: "https://barbart.ca",
  integrations: [
    {
      name: "offline-gallery",
      hooks: {
        "astro:build:done": ({ dir }) => {
          const html = readFileSync(new URL("index.html", dir), "utf8");
          const files = new Set();
          for (const [, file] of html.matchAll(
            /(?:href|src)="(\/_astro\/[\w.-]+\.(?:css|js))"/g,
          )) {
            if (file) files.add(file);
          }
          // Set iteration also visits newly added dependencies.
          for (const file of files) {
            for (const dep of imports.get(file) ?? []) files.add(dep);
          }
          const worker = new URL("sw.js", dir);
          const code = readFileSync(worker, "utf8");
          writeFileSync(
            worker,
            code.replace(
              "const GALLERY_CODE = [];",
              "const GALLERY_CODE = " + JSON.stringify([...files].sort()) + ";",
            ),
          );
        },
      },
    },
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
          const current = new Set(paintings.map((p) => p.slug));
          const labels = new Map();
          for (const prefix of ["", ...languages.map((code) => "/" + code)]) {
            const gallery = (prefix || "/") + "#collection 302";
            for (const { labelPath, slug, reusedSlugs } of paintings) {
              const path = prefix + labelPath;
              if (labels.has(path))
                throw new Error(`Duplicate printed label: ${path}`);
              labels.set(path, `${path} ${prefix}/paintings/${slug} 302`);
              // When two paintings once shared this title and neither
              // uses it today, a bookmark can't identify the right one.
              for (const old of reusedSlugs) {
                if (!current.has(old))
                  fallback.add(`${prefix}/paintings/${old} ${gallery}`);
              }
            }
            // Exact matches come first. Keep retired cards useful without
            // publishing the names or codes of private paintings.
            fallback.add(`${prefix}/q/:label ${gallery}`);
          }
          writeFileSync(
            file,
            rules + "\n" + [...labels.values(), ...fallback].join("\n") + "\n",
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
    plugins: [
      {
        name: "gallery-imports",
        generateBundle(_, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (
              chunk.type === "chunk" &&
              chunk.fileName.startsWith("_astro/")
            ) {
              imports.set(
                "/" + chunk.fileName,
                chunk.imports
                  .filter((dep) => dep.startsWith("_astro/"))
                  .map((dep) => "/" + dep),
              );
            }
          }
        },
      },
    ],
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
