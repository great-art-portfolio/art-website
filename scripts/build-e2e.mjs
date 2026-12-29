/**
 * Builds the site the browser tests run against from fixed paintings
 * (tests/fixtures/site, the 2026-10-27 collection plus a sold painting,
 * a draft and one without measurements). Her real uploads, edits and
 * trash never change what the tests see.
 *
 * The build inputs are copied to .e2e/ with the fixtures in place of
 * src/content and public/models, and built there into .e2e/dist. The
 * working tree is never touched. Playwright serves .e2e/dist.
 */
import { execFileSync } from "node:child_process";
import { cpSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";

const OUT = ".e2e";
const FIXTURES = "tests/fixtures/site";

const under = (path, dir) => path === dir || path.startsWith(`${dir}/`);

// cpSync preserves directory links. Writing fixtures through a copied
// link in a scratch checkout would overwrite the original gallery.
for (const dir of ["src", "public"]) {
  if (lstatSync(dir).isSymbolicLink())
    throw new Error(
      `Copy ${dir} into this checkout before building. A symlink could overwrite the gallery.`,
    );
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
// functions/ comes along because a studio page imports from it.
for (const entry of [
  "src",
  "public",
  "functions",
  "astro.config.mjs",
  "tsconfig.json",
  "package.json",
]) {
  cpSync(entry, `${OUT}/${entry}`, {
    recursive: true,
    filter: (p) => !under(p, "src/content") && !under(p, "public/models"),
  });
}
cpSync(`${FIXTURES}/content`, `${OUT}/src/content`, { recursive: true });
cpSync(`${FIXTURES}/models`, `${OUT}/public/models`, { recursive: true });
symlinkSync(resolve("node_modules"), `${OUT}/node_modules`, "dir");

// Built from inside the copy: some pages read src/content relative to the
// working directory.
execFileSync("pnpm", ["exec", "astro", "build"], {
  cwd: OUT,
  stdio: "inherit",
});
