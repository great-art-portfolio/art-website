import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseCommitBody,
  parseGitHubDir,
} from "../../functions/_lib/validation.ts";

describe("parseCommitBody", () => {
  it("accepts a full commit body", () => {
    const body = parseCommitBody({
      message: "Save",
      files: [{ path: "a.md", contentBase64: "eA==" }],
      delete: ["b.md"],
    });
    assert.equal(body?.message, "Save");
    assert.equal(body?.inputs.length, 1);
    assert.deepEqual(body?.deletes, ["b.md"]);
  });

  it("rejects non-objects and drops malformed fields", () => {
    const body = parseCommitBody({ message: 5, files: "x" });
    assert.equal(body?.message, "");
    assert.deepEqual(body?.inputs, []);
    assert.equal(parseCommitBody(null), null);
    assert.equal(parseCommitBody("hi"), null);
  });
});

it("keeps directory entries only from a list", () => {
  const entries = parseGitHubDir([{ name: "a.md" }, 7, {}]);
  assert.deepEqual(entries, [{ name: "a.md" }, {}]);
  assert.deepEqual(parseGitHubDir({ message: "nope" }), []);
});
