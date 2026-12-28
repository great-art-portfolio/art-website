import { it } from "node:test";
import assert from "node:assert/strict";
import {
  commitBatches,
  MAX_BINARIES,
  MAX_FILES,
} from "../../src/lib/commit-batches.ts";

/** Big studio saves split into commits the server accepts. */

const md = (n) => Array.from({ length: n }, (_, i) => ({ path: `p/${i}.md` }));

it("keeps a painting together and skips empty commits", () => {
  const files = [{ path: "a.md" }, { path: "a.jpg" }, { path: "a.glb" }];
  assert.deepEqual(commitBatches(files), [{ files, deletes: [] }]);
  assert.deepEqual(commitBatches([]), []);
});

it("splits reorders and trash at the combined file limit without losing entries", () => {
  const files = md(MAX_FILES + 1);
  const deletes = md(MAX_FILES).map((f) => "old/" + f.path);
  const batches = commitBatches(files, deletes);
  assert.deepEqual(
    batches.map((b) => b.files.length + b.deletes.length),
    [MAX_FILES, MAX_FILES, 1],
  );
  assert.deepEqual(
    batches.flatMap((b) => b.files),
    files,
  );
  assert.deepEqual(
    batches.flatMap((b) => b.deletes),
    deletes,
  );
});

it("counts photos and models toward the binary limit, excluding translations", () => {
  const photos = Array.from({ length: MAX_BINARIES }, (_, i) => ({
    path: `p/${i}.jpg`,
  }));
  const model = { path: "p/a.glb" };
  const words = { path: "src/content/translations/a.json" };
  assert.deepEqual(commitBatches([...photos, words, model]), [
    { files: [...photos, words], deletes: [] },
    { files: [model], deletes: [] },
  ]);
});
