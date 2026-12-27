import { it } from "node:test";
import assert from "node:assert/strict";
import { matchesSearch } from "../../src/lib/studio-rows.ts";

it("studio search matches all words across case and accents, or everything for a blank search", () => {
  assert.equal(matchesSearch("Rivière Rouge", "riviere"), true);
  assert.equal(matchesSearch("Late Light on the Bow", "bow light"), true);
  assert.equal(matchesSearch("Late Light on the Bow", "bow river"), false);
  assert.equal(matchesSearch("Thaw", "   "), true);
});
