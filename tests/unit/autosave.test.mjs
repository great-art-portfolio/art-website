import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AUTOSAVE_MAX_AGE_MS, readBackup } from "../../src/lib/autosave.ts";

const NOW = 1_700_000_000_000;
const backup = (fields = {}) =>
  JSON.stringify({
    title: "Prairie Moon",
    sold: true,
    savedAt: NOW,
    ...fields,
  });

describe("readBackup", () => {
  it("restores a fresh backup", () => {
    const got = readBackup(backup(), NOW);
    assert.equal(got?.title, "Prairie Moon");
    assert.equal(got?.sold, true);
    assert.equal(got?.savedAt, NOW);
  });

  it("rejects stale, undated or unreadable backups", () => {
    for (const raw of [
      backup({ savedAt: NOW - AUTOSAVE_MAX_AGE_MS - 1 }),
      backup({ savedAt: undefined }),
      null,
      "nope{",
      "null",
    ])
      assert.equal(readBackup(raw, NOW), null, String(raw));
  });
  it("ignores missing or malformed fields and keeps a deliberate blank", () => {
    const got = readBackup(backup({ title: 7, sold: "yes", w: "" }), NOW);
    assert.deepEqual(got, { savedAt: NOW, w: "" });
  });
});
