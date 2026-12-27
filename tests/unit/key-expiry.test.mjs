import { it } from "node:test";
import assert from "node:assert/strict";
import { keyWarning } from "../../src/lib/key-expiry.ts";

it("saving warns three weeks before key expiry and stops on the expiry date", () => {
  const expiry = "2026-11-10";
  assert.equal(keyWarning(null, "2026-10-20"), "");
  assert.equal(keyWarning(expiry, "2026-10-19"), "");
  assert.match(
    keyWarning(expiry, "2026-10-20"),
    /saving stops on November 10/i,
  );
  assert.match(keyWarning(expiry, expiry), /saving stopped on November 10/i);
});
