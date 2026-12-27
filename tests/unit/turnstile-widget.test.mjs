import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  __resetTurnstileCache,
  extractSiteKey,
  getTurnstileSiteKey,
} from "../../src/lib/turnstile-widget.ts";

describe("extractSiteKey", () => {
  it("accepts only string keys from the status response", () => {
    assert.equal(extractSiteKey({ turnstileSiteKey: "pk-123" }), "pk-123");
    assert.equal(extractSiteKey(null), "");
    assert.equal(extractSiteKey({}), "");
    assert.equal(extractSiteKey({ turnstileSiteKey: 42 }), "");
    assert.equal(extractSiteKey({ turnstileSiteKey: "" }), "");
  });
});

describe("getTurnstileSiteKey", () => {
  it("retries offline and empty responses, then caches the first working key", async () => {
    __resetTurnstileCache();
    const original = globalThis.fetch;
    let attempt = 0;
    globalThis.fetch = async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("offline");
      if (attempt === 2) return Response.json({ turnstileSiteKey: "" });
      return Response.json({ turnstileSiteKey: "pk-live" });
    };
    try {
      assert.equal(await getTurnstileSiteKey(), "");
      assert.equal(await getTurnstileSiteKey(), "");
      assert.equal(await getTurnstileSiteKey(), "pk-live");
      assert.equal(await getTurnstileSiteKey(), "pk-live");
      assert.equal(attempt, 3);
    } finally {
      globalThis.fetch = original;
      __resetTurnstileCache();
    }
  });
});
