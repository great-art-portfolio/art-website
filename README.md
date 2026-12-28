# [Art Portfolio](https://github.com/great-art-portfolio/art-website)

https://barbart.ca (Pages: https://art-website-cm4.pages.dev/)

[Cloudflare](https://dash.cloudflare.com/ee6937662d7aeda01d2a6f1f49a1168a/pages/view/art-website)

[Email Stuff](https://resend.com/domains/aca6af2f-c7fd-4cd1-975b-bf52e8824f29)

## Stack (all free tier)

Astro 7 (static gallery — paintings are markdown + photos in git) +
Cloudflare Pages Functions (inquiry and list emails, git publishing through
a GitHub App, the writing helper through Google's Gemini 4 Hydrogen,
translations through DeepSeek).

- Admin at `/admin`, protected by Cloudflare Access (email OTP). Saving
  publishes to git; the git-connected Pages project rebuilds (live in a few
  minutes). Buyer inquiries email via Resend and keep a short-lived D1
  delivery backup (24h once sent, 30d if failed). The email list lives in a
  Resend segment; D1 also stores operational logs (`pnpm logs`) and the local
  mock list in dev.
- The public site is built in English plus every language ticked on the
  studio's Guide page (`/fr`, `/ja`, …); see AGENTS.md "Languages".

## Browsing and photos

Visitors can swipe across a painting or use the arrows, then return to
their place in the collection. Hearts save favourites in this browser's
local storage, keyed by the painting file so a title change keeps the
heart. The saved list reuses gallery images and requests a 120-pixel
thumbnail for a painting the gallery hasn't loaded yet.

The room selector compares available, measured paintings at the same
distance. Open the selected work to inquire about it. The 3D preview loads
when its canvas is on screen and the visitor has interacted with the page.
Drag to rotate it, choose **Front view** for a straight-on look, or use
**Reset view** to restore the starting angle, zoom and position.

In a studio painting room, **More photos** adds up to nine optional views
alongside the main photo and both wall models in one save. Use actual
close-ups for texture. The gallery and wall still use the main photo.
The room preview downloads alongside the painting at low priority. Extra
photo thumbnails wait for the main photo to finish loading. Opening one
loads a larger preview, and zoom requests the original when the preview
runs out of detail.

## Deleting a painting

Delete — dashboard row or studio room, always behind a confirmation —
commits one `Delete painting: <title>` commit removing the `.md`, its
photos, and its AR models together. The page vanishes on the next Pages
rebuild, minutes later.

Nothing is purged: photos are plain git blobs (no LFS), so every version
stays in history. To bring a painting back, find the delete commit
(`git log -- <path>`) and revert it — or check the files out from the
commit before it (`git checkout <sha> -- <paths>`); push, and the page
returns on rebuild. Only destroying history itself (force-push, branch
deletion) makes a deletion permanent — ordinary commits never do.

In the studio dev loop (`pnpm dev:studio`) delete removes working-tree
files instead of committing; `pnpm studio:reset` brings them back.

## Publishing paintings and emailing collectors

A "Publish on" date goes live that day (Calgary time) on its own: the
`Publish scheduled paintings` workflow runs hourly at `:10` UTC, flips due
drafts to published, and commits — Pages rebuilds from that push. The
studio also publishes due drafts whenever it loads, so whichever runs first
wins and the other finds nothing to do. Run it by hand from the Actions tab
(Run workflow) or locally with `node scripts/publish-due.mjs`.

Every painting save checks the current file at the commit it builds on.
A concurrent change stops the save. New uploads remember their file and
upload ID so a lost response can be checked before retrying.

When the artist ticks the email box, publication writes an `announcementId`.
The `Announce published paintings` workflow handles studio pushes. The
hourly workflow handles its own pushes. Both check that the same release
is in the live catalog, its page opens and the painting is still published
in GitHub. A normal edit keeps its ID and sends nothing.

D1 records each automatic mailing in `painting_announcements` before
contacting Resend. If a run fails, check its Actions log, the row's
`status` and Resend's broadcast history. A `sending` or `failed` row
blocks an automatic resend because delivery may already have started.

## Setup

```sh
pnpm install
pnpm dev            # daily driver = dev:studio: astro on :4332 + local
                    # content API, so banner/painting/photo saves write real
                    # (uncommitted) working-tree files instead of git commits
pnpm dev:astro      # markup-only fast path (no API: admin/views publish paths 404)
pnpm dev:prod       # prod simulator: builds, then serves dist on :4331
                    # (frozen at the last build — rerun after editing content)
                    # dev uploads: copy .dev.vars.example to .dev.vars with
                    # real secrets to test publishing end to end locally
pnpm check          # astro check
pnpm test:unit      # Node runs tests/unit/*.test.mjs
pnpm build
pnpm check:inline   # no raw TS/imports in inline page scripts (see below)
pnpm build:e2e      # instrumented build required before test:e2e
pnpm test:e2e       # Playwright runs tests/*.spec.ts after build:e2e
```

CI caches only the generated images shared by the production and fixture
builds. If you change Astro's `cacheDir`, update the cache path in
`.github/workflows/ci.yml` too. The cache key separates different image
services, Astro configurations and dependency versions.

Page scripts (`.astro` `<script>` blocks) ship to the browser as classic
scripts — a static `import` or any TypeScript syntax kills the whole
handler with no error surfaced in CI. So: plain JavaScript plus dynamic
`import()` in page scripts only (shared logic lives in `src/lib/*.ts`,
imported dynamically), page data via `data-*` attributes instead of
`define:vars` (which disables bundling), and `check:inline` fails the
build if raw syntax slips into `dist/`. The smoke suite covers the
reveal toggle, inquiry validation, and admin graceful fallbacks against
the real Pages runtime; live-secret delivery stays a manual checklist
(see the warning at the top of `tests/smoke.spec.ts`).

First-time Cloudflare provisioning:

```sh
pnpm wrangler d1 create art-gallery-db   # paste id into wrangler.toml
pnpm db:migrate                         # applies only pending migrations on remote D1
```

Git publishing (so `/admin` can save paintings + banner) uses a GitHub
App, so no key ever expires: `pnpm github:app` creates it through the
manifest flow and stores `GITHUB_APP_ID` + `GITHUB_APP_KEY` as Pages
secrets. `GITHUB_REPO` / `GITHUB_BRANCH` are vars in `wrangler.toml`. A
`GITHUB_TOKEN` (PAT) still works as a fallback.

Secrets (dashboard, never committed): `RESEND_API_KEY`, `ARTIST_INBOX`
(where buyer notes and list replies land), `ADMIN_API_TOKEN`,
`GITHUB_APP_ID` / `GITHUB_APP_KEY`, `GEMINI_API_KEY` (Google AI Studio,
free tier, for the writing helper) and `DEEPSEEK_API_KEY` (DeepSeek, for
translations), both set on z with `keys key add gemini|deepseek`
(ccez-keys), `TURNSTILE_SECRET_KEY`, `ALERTS_TOKEN` (also a GitHub
Actions secret, for both publishing workflows), optional
`PUSHOVER_*`, and later `STRIPE_*`, `SHIPPO_API_TOKEN` /
`AYRSHARE_API_KEY` with their `ENABLE_*` flags. `ARTIST_SENDER` is a var
(`Gallery <hello@barbart.ca>`).

Who sees what: buyers always see the sender (`ARTIST_SENDER`, the
gallery face). They never see the inbox on the site — inquiry mail
is addressed to it without them on it, and replies go to the buyer
directly. List emails carry the inbox as their reply-to, so it must be an
address buyers may see. Cloudflare Email Routing forwards
`artist@barbart.ca` and `hello@barbart.ca` to her Gmail; once that's
verified, `ARTIST_INBOX` is `artist@barbart.ca`, and Gmail's "Send mail
as" (through Resend SMTP) sends her replies from it too, so her Gmail
address never reaches a buyer.

## Analytics & offline

- Aggregate stats: Cloudflare Web Analytics. Dashboard → Web Analytics →
  Add site, then build with `PUBLIC_CF_BEACON_TOKEN=<token> pnpm build`.
  Cookieless, so no banner (see `/privacy`). Per-painting views come from
  the same dashboard (per-page stats) — no counter code.
- Offline: `public/sw.js` caches the shell + artwork and replays queued
  inquiries via Background Sync. Install the site to the iPhone/iPad
  home screen for the app icon.
- AR: upload with "view on your wall" checked generates GLB + USDZ models
  (three.js, on-device) committed to `public/models`; painting pages render
  them with `<model-viewer>` (Scene Viewer on Android, Quick Look on iOS).
- Spam: Turnstile (managed widget). The public `TURNSTILE_SITE_KEY` lives
  in `wrangler.toml`; the `TURNSTILE_SECRET_KEY` secret (dashboard) is the
  on switch — without it `/api/status` hands out no site key and only
  localhost accepts the forms (local runs and CI); a deployed copy without
  the secret refuses them. A Cloudflare rate-limit rule caps POSTs to
  `/api/inquiries` and `/api/collectors` at 8 per 10 seconds per visitor.

## Security

- Studio API: an Access-cookie request that changes something must come
  from the site's own pages (`Sec-Fetch-Site`/`Origin`, in `requireAdmin`);
  the Access cookie is HttpOnly and SameSite=Lax. Bearer tokens compare in
  constant time.
- Studio writes are limited to painting/photo/model/text file types
  (`functions/_lib/gallery-paths.ts`). Inquiries take the painting's title
  and price from `/catalog.json`, never the browser.
- Headers: `public/_headers` for pages, `functions/api/_middleware.ts` for
  API responses. Always Use HTTPS on, TLS 1.2 minimum, DMARC
  `p=quarantine` (Resend's DKIM aligns).
- GitHub: secret scanning with push protection; CI runs with read-only
  repo access. The repo is public on purpose (art friends may fork it), so
  drafts are visible in git.

## Licence

The code is MIT, so other artists are welcome to fork it for their own
work. Barbara's paintings, photos, models and words (`src/content/`,
`public/models/`) are © Barbara Straka, all rights reserved. See
[LICENSE](LICENSE). A fork starts by replacing `src/content/paintings/`
with its own paintings.

## Docs

- [docs/DECISIONS.md](docs/DECISIONS.md) — why git content, Access, Resend, languages
- [docs/LEARNED.md](docs/LEARNED.md) — notes from building this
- [docs/RESOURCES.md](docs/RESOURCES.md) — inspiration links
