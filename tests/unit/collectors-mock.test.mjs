import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mockList } from "../../functions/_lib/collectors-mock.ts";
import { onRequestGet, onRequestPost } from "../../functions/api/collectors.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  collectorsEnv,
  createCollectorsDb,
  siteOriginFor,
} from "../../scripts/studio-collectors.mjs";

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "gallery-list-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const FLAG = { COLLECTORS_MOCK: "true" };

function req(url, body) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

it("enables mock delivery only with the flag on localhost", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    assert.equal(
      mockList(FLAG, new Request(`http://${host}/api/collectors`)),
      true,
    );
  }
  assert.equal(
    mockList({}, new Request("http://127.0.0.1/api/collectors")),
    false,
  );
  assert.equal(
    mockList(FLAG, new Request("https://barbart.ca/api/collectors")),
    false,
  );
});

it("forces local delivery settings even when the studio has a key", (t) => {
  const root = workspace(t);
  writeFileSync(
    join(root, ".dev.vars"),
    '# test\nRESEND_API_KEY=re_test\nARTIST_SENDER="G <a@b.c>"\nCOLLECTORS_MOCK=false\n',
  );
  const env = collectorsEnv(root, createCollectorsDb(root));
  assert.equal(env.COLLECTORS_MOCK, "true");
  assert.equal(env.RESEND_API_KEY, "re_test");
  assert.equal(env.ARTIST_SENDER, "G <a@b.c>");
});

describe("mock endpoint", () => {
  const endpoint = siteOriginFor("127.0.0.1:4333") + "/api/collectors";
  const email = "fan@example.com";
  const post = (env, body) =>
    onRequestPost({ request: req(endpoint, { email, ...body }), env });
  async function count(env) {
    const res = await onRequestGet({ request: new Request(endpoint), env });
    return (await res.json()).total;
  }

  it("only counts confirmed subscribers and remembers them after a restart", async (t) => {
    const root = workspace(t);
    const env = collectorsEnv(root, createCollectorsDb(root));
    const join = await post(env);
    assert.equal(join.status, 201);
    const data = await join.json();
    assert.equal(data.ok, true);
    const url = new URL(data.devConfirmUrl);
    assert.equal(url.origin, "http://127.0.0.1:4332");
    assert.equal(url.searchParams.get("email"), email);
    assert.equal(await count(env), 0);
    const res = await post(env, { action: "confirm", token: "forged" });
    assert.equal(res.status, 400);
    assert.equal(await count(env), 0);
    const confirm = await post(env, {
      action: "confirm",
      token: url.searchParams.get("token"),
    });
    assert.equal(confirm.status, 200);
    assert.equal(await count(env), 1);

    env.DB = createCollectorsDb(root);
    const list = await onRequestGet({
      request: new Request(endpoint + "?list=1"),
      env,
    });
    assert.deepEqual(
      (await list.json()).contacts.map((c) => c.email),
      [email],
    );
    const again = await post(env);
    assert.equal(again.status, 201);
    assert.deepEqual(await again.json(), { ok: true, emailed: true });
    assert.equal(await count(env), 1);
    const leave = await post(env, { action: "unsubscribe" });
    assert.equal(leave.status, 200);
    assert.equal(await count(env), 0);
  });

  it("refuses the dev endpoint off localhost even with the flag", async (t) => {
    const res = await onRequestPost({
      request: req("https://barbart.ca/api/collectors", {
        email: "fan@example.com",
      }),
      env: { ...FLAG, DB: createCollectorsDb(workspace(t)) },
    });
    // A deployed site with no spam-check secret refuses before anything
    // else, mock or not.
    assert.equal(res.status, 403);
  });
});
