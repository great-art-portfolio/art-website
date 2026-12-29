import { it } from "node:test";
import assert from "node:assert/strict";
import { viewsLabel } from "../../src/lib/views.ts";

it("view counts use singular, plural and compact units at each threshold", () => {
  for (const [count, label] of [
    [0, "0 views"],
    [1, "1 view"],
    [999, "999 views"],
    [1000, "1k views"],
    [1150, "1.15k views"],
    [1234, "1.23k views"],
    [12_345, "12.3k views"],
    [999_999, "999k views"],
    [1_000_000, "1m views"],
    [2_500_000, "2.5m views"],
    [1_500_000_000, "1.5b views"],
  ])
    assert.equal(viewsLabel(count), label, String(count));
});
