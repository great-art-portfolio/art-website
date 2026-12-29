import assert from "node:assert/strict";
import { it } from "node:test";
import { onRequestPost } from "../../functions/api/shipments.ts";

const to = {
  name: "Sam",
  street1: "1 Main Street",
  city: "Calgary",
  state: "AB",
  zip: "T2P 0A1",
  country: "CA",
};

function post(action, changes = {}) {
  return onRequestPost({
    request: new Request("http://127.0.0.1/api/shipments", {
      method: "POST",
      body: JSON.stringify({
        action,
        ...(action === "buy" ? { rateId: "rate_local" } : { to, weightLb: 3 }),
        ...changes,
      }),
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

it("distinguishes no shipping rates from a missing or unfinished quote", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ rates: [] }));
  assert.deepEqual(await (await post("rates")).json(), { rates: [] });
  for (const reply of [{ status: "ERROR" }, { status: "WAITING", rates: [] }]) {
    globalThis.fetch.mock.mockImplementationOnce(async () =>
      Response.json(reply),
    );
    assert.equal((await post("rates")).status, 500);
  }
});

it("catches incomplete shipment requests before calling the carrier", async (t) => {
  const carrier = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ rates: [] }),
  );
  for (const changes of [
    { action: "unknown" },
    { weightLb: 0 },
    { weightLb: "heavy" },
    { to: { ...to, zip: " " } },
  ])
    assert.equal((await post("rates", changes)).status, 400);
  assert.equal((await post("buy", { rateId: " " })).status, 400);
  assert.equal(carrier.mock.callCount(), 0);
});
