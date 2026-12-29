import assert from "node:assert/strict";
import { it } from "node:test";
import { onRequestPost } from "../../functions/api/shipments.ts";

function post(action) {
  return onRequestPost({
    request: new Request("http://127.0.0.1/api/shipments", {
      method: "POST",
      body: JSON.stringify({ action, rateId: "rate_local" }),
    }),
    env: { ENABLE_SHIPPO: "true", SHIPPO_API_TOKEN: "mock" },
  });
}

it("confirms a label only when Shippo reports a purchase and supplies the details", async (t) => {
  const label = {
    status: "SUCCESS",
    label_url: "https://carrier.test/label.pdf",
    tracking_number: "CA123",
  };
  let reply = label;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(reply, { status: 201 }),
  );
  assert.deepEqual(await (await post("buy")).json(), {
    labelUrl: label.label_url,
    trackingNumber: label.tracking_number,
  });
  for (reply of [
    { status: "ERROR", label_url: null, tracking_number: null },
    { ...label, status: "QUEUED" },
    { ...label, label_url: "" },
    { ...label, tracking_number: null },
  ]) {
    const res = await post("buy");
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /Check Shippo/);
  }
});

it("distinguishes no shipping rates from a missing quote", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ rates: [] }));
  assert.deepEqual(await (await post("rates")).json(), { rates: [] });
  globalThis.fetch.mock.mockImplementationOnce(async () =>
    Response.json({ status: "ERROR" }),
  );
  assert.equal((await post("rates")).status, 500);
});
