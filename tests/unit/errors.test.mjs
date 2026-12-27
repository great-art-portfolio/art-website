import { it } from "node:test";
import assert from "node:assert/strict";
import { errorMessage } from "../../src/lib/errors.ts";

it("error messages preserve useful text and fall back for empty or unknown errors", () => {
  assert.equal(errorMessage(new Error("Nope")), "Nope");
  assert.equal(errorMessage("plain words"), "plain words");
  for (const err of [new Error(""), "", null, 500]) {
    assert.equal(errorMessage(err), "Something went wrong.");
  }
});
