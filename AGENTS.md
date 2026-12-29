# art-website — agent handbook

Barbara Straka's gallery + studio. Astro 7, Cloudflare Pages + Functions,
content collections for paintings. One artist, a few uploads a month.

## The loops

Fast loop (every change): `format:check` → `lint` → `astro check` →
`typecheck` → `build` → `check:inline` (it scans `dist/`,
so the build comes first). One spec file: `build:e2e`, then
`pnpm test:e2e tests/<name>.spec.ts` — the Playwright config boots the
Pages runtime on :4331 itself, so no manual server is needed.

The browser tests never see her live paintings: `pnpm build:e2e` copies
the build inputs to `.e2e/` with `tests/fixtures/site` (her collection as
of 2026-10-27, before that day's uploads) in place of `src/content` and
`public/models`, and Playwright serves `.e2e/dist`. Her uploads, edits and
trash used to turn CI red; now they can't. Tests that read painting files
read the fixtures. Rebuild with `build:e2e` after a change, or 4331 serves
the old e2e build. The CI order:
`format:check → lint → astro check → typecheck → test:unit → build →
check:inline → build:e2e → e2e`.

`format` before committing; `format:check` and `lint` must be clean.
Never commit with a red gate to "fix later".

## Check Google's wall viewer first (since 2026-11-06)

Android's "View on your wall" opens Google's Scene Viewer, which the Google
app has closed on open since 17.66 (October 2026). While it does, the button
turns into "Try again with fallback" and opens our WebXR viewer
(`src/lib/wall-ar.ts`). The owner prefers Google's. At the start of any work
here, check whether Google has fixed it, and tell the owner when it has:

- Threads: google/model-viewer#5210 (a Google engineer said a fix "is going
  live", no date), google-ar/arcore-android-sdk#1795 and #1797
  (`gh issue view 5210 -R google/model-viewer --comments`).
- On the owner's S24, when adb reaches it: note the Google app's
  `versionName` (`dumpsys package com.google.android.googlequicksearchbox`),
  then open Google's Astronaut sample through Scene Viewer and see whether
  it stays open.

Last checked on the S24 on 2026-12-10: still closes within a second
(Google app 17.82.15, ARCore 1.58). The threads going quiet proves
nothing; only the phone does.

Once it's fixed nothing needs changing: the bounce stops, so the relabel
never shows. Keep our viewer as the fallback.

## Port 4331 serves a build, not src

`pnpm dev:prod` is `astro build` + `wrangler pages dev dist` (her real
paintings); the e2e server on the same port serves `.e2e/dist`. The browser
always shows the last build — rebuild after every change or you will
chase stale CSS. (`dev:astro` is live src; `dev` is the studio loop below;
tests and review use 4331.)

## Studio dev loop (writable content without prod)

`pnpm dev:studio` runs astro dev on :4332 plus a localhost content API
on :4333 (`scripts/studio-dev-server.mjs`), which the dev-only Vite proxy
answers `/api/*` from. Same contract as the Pages Functions, backed by the
working tree: banner, Instagram handle, painting, photo, and model writes
land as uncommitted files. The email list runs the REAL collectors handler with
a file-backed mock table: the loop completes locally, and `*@resend.dev`
addresses additionally ride the true API when `.dev.vars` holds a key.
Never test publish flows in prod.
`pnpm studio:reset` restores gallery paths (`src/content`,
`public/models`) and deletes new studio outputs — nothing else is
touched. The sidecar never ships; the static build and 4331 are
unaffected, and with it stopped the client falls back to practice mode.

## Finding the right workflow

The paths below start at `src/`. Run `pnpm check:editor` for TypeScript
and focused tests of merges, retries, publication and backups. For the UI,
build with `pnpm build:e2e`, then run `pnpm test:e2e tests/studio-painting.spec.ts`.

- `components/StudioPainting.ts` connects the editor to each new page.
  Each room owns its form, preview, suggestions, photos and save session
  under `components/editor/`. Keep mutable editor state inside these
  factories. A late response belongs to the room that started the work.
- `lib/painting-save.ts` decides what to merge, retry, reject or announce.
  Keep it independent of browser APIs. Add decision cases to
  `tests/unit/painting-save.test.mjs`. The backing file format lives in
  `lib/painting-edit.ts`.
- In `components/editor/`, `form.ts` owns field baselines and backups,
  `session.ts` guards in-flight work and completion, `upload.ts` handles
  new paintings, `edit.ts` handles saves and visibility changes, and
  `commit.ts` prepares files shared by edits and recovered uploads.
  Only a confirmed missing destination can retry a create.
- Each dashboard page loads its own entry in `components/studio/`.
  `collection.ts` loads and renders the dashboard. Ordering, trash,
  scheduled publishing, translation catch-up and search have separate files.
  Start with `tests/admin-studio.spec.ts` for collection changes.
- `components/PaintingDetail.astro` owns the shared markup.
  `components/painting/index.ts` connects the viewer, inquiry, room,
  lightbox and buyer actions. `layouts/client.ts` loads signup, offline,
  language and header behavior. The Astro style blocks import CSS in
  cascade order to preserve component scoping.

## Page scripts: plain JS discipline

Put substantial browser behavior in bundled TypeScript, loaded with
`<script src="./path.ts"></script>`. Inline blocks follow the rules below.

Inline `<script>` blocks are plain JavaScript, no TypeScript, no
`define:vars` (it emits raw — dynamic `import()` becomes a 404ing
relative URL). Page data flows through `#main data-*` attributes; Vite
bundles the block and `import("../lib/x")` resolves.

- View Transitions keep modules alive across navigations: the script runs
  once per document. Read `dataset` live on every use — eval-time consts
  go stale and the next page inherits the previous one's data. Wire-up
  functions run immediately AND on `astro:page-load`, guarded so a
  double-fire on the same DOM wires nothing twice.
- `check:inline` parses these blocks — keep them parseable.

## TypeScript strictness: do not relax it

`astro/tsconfigs/strictest` plus `exactOptionalPropertyTypes` and
`noUncheckedIndexedAccess`. You will hit three errors; the fixes are:

1. Optional props assignability — add `| undefined` to the receiving
   type, don't make the prop required.
2. Nullable DOM lookups — `getElementById` returns `T | null`; narrow
   before use. The `$()` helper in the islands throws on missing ids.
3. Bare `HTMLElement` has no `.alt` / `.reset` / `.focus` / `.value` —
   narrow with `instanceof` (`el instanceof HTMLInputElement ? el : null`),
   never a cast. JSDoc annotations do NOT survive `astro check` (comments
   are stripped when scripts are extracted) — structure the code so it
   typechecks annotation-free. Window-level browser globals live once in
   `src/client-globals.d.ts`.
4. `dataset["data-local-edit"]` is `undefined` — hyphenated data attrs
   read camelCase (`dataset.localEdit`).

Never let a lib module import something node can't load (move
API-dependent helpers to `lib/api.ts`).

Cloudflare Pages bundles `functions/` with its own older wrangler (3.x),
not the repo's: no import attributes (`with { type: "json" }`) or other
new syntax anywhere Functions import, and no JSON imports at all (node
tests can't load them without the attribute). Functions that need build
data read it from `/catalog.json` through `env.ASSETS`. Check with
`npx wrangler@3 pages functions build --outdir /tmp/fn` when in doubt.

## Where logic lives

- Shared logic in `src/lib/`, never duplicated between islands. There is
  exactly one editor (the studio rooms) and one painting presentation
  (`PaintingDetail.astro`, modes buy/edit/draft) — no parallel editors.
- No React, no islands framework: Astro static markup + small client
  scripts. Don't add one.
- Paintings are git content (`src/content/paintings/*.md`). `draft: true`
  hides a painting from gallery, buyer pages, and static paths until
  published. Saving commits .md + photo (+ AR models); Pages rebuilds —
  live in a few minutes.
- Languages: the public site is built in English at the root and in each
  language she ticks on the Guide page (`src/content/languages.json`)
  under `/<code>/`. Every buyer-facing word lives in `src/i18n/en.ts`;
  the other language files have its exact shape (a missing line is a type
  error). Pages are views in `src/views/` rendered by `src/pages/*` (English)
  and `src/pages/[locale]/*`. Her painting and banner words are translated
  by DeepSeek when she saves (`/api/translate`, never on localhost unless
  `TRANSLATE_LOCAL=true`) into `src/content/translations/<md stem>.json`,
  keyed by a hash of the English; a stale or missing translation shows her
  English, and the dashboard catches it up. Inquiries and checkout always
  carry her English title. The studio stays English.
- The painting room's writing helper (`/api/suggest`) is Google's Gemini 4
  Hydrogen (`functions/_lib/gemini.ts`: the photo inline, low thinking,
  JSON by schema), on a free-tier `GEMINI_API_KEY`. A 429 is Google's free
  limit: she reads "Google's free limit is used up for now — try again
  later", and no other model answers instead. `pnpm compare:helpers` puts
  its ideas beside DeepSeek's for three of her paintings on one sheet.
- `/admin/*` is behind Cloudflare Access (email OTP) in production;
  `ADMIN_API_TOKEN` is local backup, remembered per browser.
- Dev practice: on localhost without a token, studio saves go to a
  localStorage overlay the dashboard merges — never git. A stored token
  means the commit, even on localhost. Live hosts never practice.
  Exception: under `pnpm dev:studio` the local content API is the backend,
  so saves write real working-tree files (still uncommitted) — no overlay,
  no token needed.
- Email testing: localhost + `COLLECTORS_MOCK` keeps the join/confirm/leave
  loop local (confirm link rides home in the response). With a real
  `RESEND_API_KEY` in `.dev.vars`, subscribing a `*@resend.dev` test address
  additionally sends the true confirm — check Resend's dashboard, then finish
  the loop with the local link. Nothing else may leave a dev machine, and
  never test with `@example.com` (Resend 422s it outright). Docs:
  [test emails](https://resend.com/docs/dashboard/emails/send-test-emails),
  [safe test
  addresses](https://resend.com/docs/knowledge-base/what-email-addresses-to-use-for-testing),
  [E2E with
  Playwright](https://resend.com/docs/knowledge-base/end-to-end-testing-with-playwright).

## What the studio already does (check before saying something is missing)

`/admin` is her dashboard: her paintings as Available, Sold, Drafts
(scheduled ones included) and Trash. Its other pages: `/admin/paintings/new` and
`/admin/paintings/<slug>` (one painting's edit room: title, price, size, Sold
box, photo, AR model), `/admin/qr-codes` (the 5×7" artist plaque for print or
client-side PDF, optional Instagram handle persisted in
`src/content/instagram.txt` for the plaque, its own painted Instagram QR card,
public footer, and painting JSON-LD `sameAs`. The Instagram card uses
`paintedQrSvg`. Printable painting cards and desktop `.ar-qr` use
`lib/painting-qr.ts` to sample dry-brush colours from each painting at build
time), `/admin/banner`,
`/admin/email` (her email list and sending), `/admin/metrics`, `/admin/guide` (her
how-to, and the site's languages). Prices change one painting at a time
in its edit room; there is no batch price edit. Before telling the owner
a feature doesn't exist, `ls src/pages/admin` and grep for it.

## Where to check a save or delivery

- The studio can be newer than the static pages. `src/components/StudioSettings.ts`
  loads the current language choices and Instagram handle. Their saves and
  the banner send the exact text that was loaded in `expected[path]`.
  `src/lib/studio-settings.ts` lists those files. Both `functions/api/commit.ts`
  and `scripts/studio-dev-api.mjs` check them before writing.
- A painting can change names and another can take its old URL. In
  `functions/api/inquiries.ts`, `work_key` identifies the work and
  `submission_id` follows a queued note across retries. The note's D1 row
  is updated in place. See `tests/unit/logging.test.mjs` for the rename
  and recovery cases, and `tests/gallery.spec.ts` for dropped connections.
- `deliveryPolicy` in `functions/api/notify.ts` maps each broadcast outcome
  to what happens next. A failed list read can retry automatically. A lost
  reply after sending keeps the reservation to prevent duplicates. See
  `tests/unit/notify-api.test.mjs` and `tests/unit/scheduled-alerts.test.mjs`.

## Logs and errors (for agents)

This site is built and kept by agents, so errors are logged for agents
to read, and what people see is written for people, separately.

- Read first when anything is reported broken: `pnpm logs` (errors and
  warnings, last 7 days, newest first). Narrow with `--since 2h`,
  `--event sale`, `--level error`, `--source client`, `--limit 100`.
  `pnpm logs --inquiries --failed` shows unresolved inquiries. A stale
  "received" row can mean a lost delivery receipt, so verify the outcome
  before resending. `--local` reads the dev/e2e D1.
- Server: log with `logEvent(env, { event, message, err, detail, request })`
  from `functions/_lib/log.ts`, never bare `console.error`. It writes the
  D1 `logs` table and one JSON console line (`wrangler pages deployment
tail`), and never throws. `event` is a stable dotted key
  (`area.what_happened`); `detail` is small JSON context (status codes,
  provider answers, slugs), never secrets.
- The `/api/*` middleware logs every 5xx (except 501, a switched-off
  feature) with route and ray id, and turns anything an endpoint throws
  into a plain 500, so a missed catch still leaves a trace.
- Browser: `src/lib/report.ts` posts uncaught errors and rejected promises
  from every page to `/api/log` (stored as `client.*`, capped per visit and
  per ten minutes). Studio code calls `reportError(event, err)` where it
  catches a failure, and every error toast she's shown is logged as
  `client.studio.shown` (warn), so an agent sees exactly what she saw.
- A failure must never read as success or as "nothing to do": a list that
  couldn't be read throws instead of returning empty, a send that didn't go
  out answers `failed: true`, and a save whose safety checks couldn't run
  stops. Best-effort catches (storage, vibrate, Background Sync) stay
  silent and say so in a comment.
- Every inquiry is saved to the D1 `inquiries` table before it's emailed.
- Retention: log rows older than 90 days are trimmed as new ones arrive.
- Add new schema changes as numbered files after `0009_gallery.sql` in
  `migrations/`. Wrangler tracks applied files in `d1_migrations`. Run
  `pnpm db:migrate:local` first and `pnpm db:migrate` before merging code
  that needs the change. Never replay the retired 0001–0008 scripts.

## Taste (non-negotiable)

The owner's taste is final. For any change in visual direction, show 2–4
options with screenshots (phone, iPad, desktop, dark and light) on the real
build and let them pick.

- Mom never handles tokens, secrets, or CLIs. Plain words everywhere.
- Warm and rich, not minimal. The owner tried a stripped-down "gallery
  wall" (no header bar, flat wall, stacked wall-label captions, one featured
  painting) and found it boring and empty. Keep what they chose instead:
  the translucent sticky header with blur, the warm drifting background
  wash, orange accent labels and prices, the full hero (orange label,
  headline, lede, two buttons, the three-point strip), and the staggered
  12-column grid of matted cards. The mats (gallery cards, the hero
  painting, the painting page) have no outline, only the panel and its
  shadow (owner, 2026-10-27); the shadowless sold grid keeps its outline.
- The hero's right half holds her newest painting (`pickFeatured`, by
  `dateAdded`), with "Newest painting" at the right end of its title line,
  under the painting's corner, so both columns start level. The studio banner is a cream note with one strip of tape
  and her first name, taped to that painting's corner (beside the
  headline when there are no paintings). The grid skips that painting.
- The public header is clear at the top and the bar fills in with the
  scroll itself (`--bar`), never on a timer.
- Primary buttons hover a step darker (light) or brighter (dark), never
  flipping to a different color.
- Don't repeat the artist's name: the wordmark already says it, so the
  hero headline stays generic.
- Real sizes inside the stagger. Paintings keep their shape. A painting at
  least twice her typical area, or a wide one, takes the 8-column slot (the
  full row when it's both), and dense flow fills in beside it
  (`lib/gallery-layout.ts`).
- Captions stay on two lines: the title, then the orange price and the
  size together. Prices read "$140 CAD" (no ".00") wherever a buyer sees
  one.
- Prices read "$140 CAD" in the studio too (`formatPriceCAD`; the old
  "$140.00" formatter is gone).
- Type: Fraunces (`var(--serif)`, self-hosted, SIL OFL) and system sans;
  script (Caveat) only for the wordmark and the banner note. Never
  hard-code a serif stack. The rule (owner's pick, cz decision `abc80382`,
  Oct 7 2026): serif for the hero headline, section headings, and painting
  names (card titles and the painting page title); sans for everything
  read or bought: body, the lede, labels, buttons, and prices. Prices are
  bold orange sans on the grid and the painting page alike. `h1`, `h2`
  and `.serif` get the serif from a `:global` rule in `Layout.astro`
  (scoped, it never reached page headings); don't re-set it per page.
  No italic titles, no serif lede.
- Motion is expected, not optional. Every interaction gets a considered
  response: hovers, folds, toasts, and reveals ease in, mostly through
  opacity and color. Signature moments: the background drifts slowly, and
  a tapped painting grows into its own page (a shared `transition:name`)
  and shrinks back. New motion should feel like something that happens in
  a gallery, not decoration.
- Reduced motion kills movement, never fades: slides, lifts, expands, the
  drift, and the painting morph go instant; color and opacity transitions
  still run.
- Three screens, always: every visual change is looked at on iPhone
  (~390px), iPad (~820px), and desktop (~1280px) widths, in dark and light,
  in a real browser.
- One focus ring only (accent outline, never outline + border change).
- Prose measures 50–70 characters a line: admin text sections
  (`.admin section.prose`, 40rem) stay narrow while the collection grid
  keeps the full width its cards need. Same rule for buyer prose.
- Whitespace separates, never divider lines in the studio: no hairlines
  under admin headings or fold counts, no boxes around sections.
- Painting descriptions and the "Interested?" button are primary: full-ink
  text and a solid button in both themes. Muted grey is for secondary
  asides only.
- Script-built nodes never carry Astro's scope attribute — style them
  with whole-selector `:global()` twins, and re-assert `[hidden]` whenever
  author `display` beats the UA rule. Pseudo-element-only selectors such
  as `::view-transition-*` need `:global()` too, or scoping breaks them.

## Crash recovery

Port 4331, commit along the way, verify in a real browser before claiming
done.
Fresh checkout (or wiped `.wrangler/`): run `pnpm db:migrate:local`
once — local D1 state is gitignored, and without its tables the
collector e2e tests fail with `no such table`.
