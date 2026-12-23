import { defineConfig } from "@playwright/test";

// Serves the e2e build (`pnpm build:e2e`: fixed fixture paintings, never
// her live ones) through the Pages runtime, static pages and Functions,
// without secrets.
export default defineConfig({
  testDir: "./tests",
  // Node runs tests/unit/*.test.mjs separately. Loading those modules
  // during Playwright discovery would start a second unit run.
  testMatch: "**/*.spec.ts",
  timeout: 30_000,
  // wrangler pages dev sometimes drops the first navigation while the
  // worker is still starting.
  retries: 1,
  // Not 4321: another project uses that port, and reuseExistingServer would
  // run the suite against it.
  use: { baseURL: "http://127.0.0.1:4331" },
  webServer: {
    command: "pnpm wrangler pages dev .e2e/dist --port 4331 --ip 127.0.0.1",
    url: "http://127.0.0.1:4331/",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
