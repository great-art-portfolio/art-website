import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dollarsToCents,
  formatPriceCAD,
  formatPriceShort,
} from "../../src/lib/money.ts";

describe("dollarsToCents", () => {
  it("converts dollars to integer cents", () => {
    assert.equal(dollarsToCents(140), 14000);
    assert.equal(dollarsToCents(19.99), 1999);
    assert.equal(dollarsToCents(125.005), 12501);
    assert.equal(dollarsToCents(1.005), 101);
    assert.equal(dollarsToCents(0.004), null);
  });

  it("rejects zero, negative, and non-finite prices", () => {
    for (const price of [0, -5, NaN, Infinity])
      assert.equal(dollarsToCents(price), null);
  });
});

it("formats dollar and cent inputs with cents only when needed", () => {
  assert.equal(formatPriceShort(1250), "$1,250");
  assert.equal(formatPriceCAD(14000), "$140 CAD");
  assert.equal(formatPriceCAD(14050), "$140.50 CAD");
});
