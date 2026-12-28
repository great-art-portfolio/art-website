import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMarkdown,
  parsePainting,
  patchPainting,
  publishDue,
} from "../../src/lib/painting-edit.ts";
import { onRequestPost as notifyPost } from "../../functions/api/notify.ts";
import { sendAlerts } from "../../scripts/send-scheduled-alerts.mjs";

/** Alerts ticked on a scheduled painting: remembered in its file, sent on
 * its day by whichever publishes it, then dropped. */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const base = {
  title: "Thaw",
  price: 100,
  alt: "",
  description: "Words.",
  imageFile: "thaw.jpg",
  widthIn: 12,
  heightIn: 12,
  depthIn: null,
  medium: "",
  draft: true,
  modelGlb: "",
  modelUsdz: "",
};

it("keeps the email choice on undated drafts without requesting delivery", () => {
  const scheduled = buildMarkdown({
    ...base,
    publishOn: "2026-11-01",
    alertOnPublish: "push,email",
  });
  // "push" (browser alerts, since removed) is dropped; email stays.
  assert.match(scheduled, /^alertOnPublish: "email"$/m);
  assert.equal(parsePainting(scheduled)?.alertOnPublish, "email");
  const noDate = buildMarkdown({
    ...base,
    publishOn: "",
    alertOnPublish: "email",
  });
  assert.equal(parsePainting(noDate).alertOnPublish, "email");
  assert.doesNotMatch(noDate, /publishOn:|announcementId:/);
  const edits = parsePainting(scheduled);
  const unticked = patchPainting(scheduled, { ...edits, alertOnPublish: "" });
  assert.equal(parsePainting(unticked)?.alertOnPublish, "");
  const restored = patchPainting(unticked, {
    ...edits,
    alertOnPublish: "email",
  });
  assert.equal(parsePainting(restored)?.alertOnPublish, "email");
  const unscheduled = patchPainting(restored, { ...edits, publishOn: "" });
  assert.equal(parsePainting(unscheduled).alertOnPublish, "email");
  assert.doesNotMatch(unscheduled, /publishOn:|announcementId:/);
  const published = patchPainting(unscheduled, { ...edits, draft: false });
  assert.doesNotMatch(published, /publishOn:|alertOnPublish:|announcementId:/);
  assert.doesNotMatch(publishDue(scheduled), /alertOnPublish/);
});

describe("the workflow's alerts key", () => {
  const env = { ALERTS_TOKEN: "nightly", ADMIN_API_TOKEN: "admin" };
  const call = (body, token = "nightly") =>
    notifyPost({
      request: new Request("https://barbart.ca/api/notify", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
      env,
    });

  it("allows only standard alerts for real paintings with the correct key", async () => {
    assert.equal((await call({ email: true })).status, 404);
    assert.equal((await call({ email: { subject: "x" } })).status, 403);
    assert.equal((await call({ email: true }, "guess")).status, 401);
  });
});

describe("send-scheduled-alerts", () => {
  const send = (wait = 1000) =>
    sendAlerts("https://barbart.ca", "nightly", "release", wait, 1);
  it("waits for the deployed release and gives up at the deadline", async () => {
    let calls = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, "https://barbart.ca/api/notify");
      assert.equal(init.headers.Authorization, "Bearer nightly");
      assert.deepEqual(JSON.parse(init.body), {
        email: true,
        announcementId: "release",
      });
      return ++calls === 1
        ? new Response("", { status: 404 })
        : Response.json({ emailed: true, emailTotal: 12 });
    };
    assert.equal((await send()).emailTotal, 12);
    assert.equal(calls, 2);
    calls = 0;
    await assert.rejects(send(0), /404/);
  });
  it("bounds retries for a subscriber lookup outage", async () => {
    for (const recover of [true, false]) {
      let attempts = 0;
      globalThis.fetch = async () =>
        Response.json(
          ++attempts > 1 && recover
            ? { emailed: true, emailTotal: 1 }
            : { emailed: false, failed: true, retryable: true },
        );
      if (recover) assert.equal((await send()).emailed, true);
      else await assert.rejects(send(), /failed/);
      assert.equal(attempts, recover ? 2 : 4);
    }
  });
  it("never retries an uncertain send or a cancelled publication", async () => {
    for (const status of [401, 409, 500, 200]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return Response.json({ failed: true }, { status });
      };
      await assert.rejects(
        send(),
        status === 200 ? /failed/ : new RegExp(String(status)),
      );
      assert.equal(calls, 1);
    }
  });
});
