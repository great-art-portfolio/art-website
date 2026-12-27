import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mockList } from "../../functions/_lib/collectors-mock.ts";
import { onRequestGet, onRequestPost } from "../../functions/api/collectors.ts";

/** Dev mock list: localhost only, backed by D1, without Resend. */

const FLAG = { COLLECTORS_MOCK: "true" };

function req(url, body) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function stubDb() {
  const rows = new Map();
  return {
    rows,
    prepare: (sql) => ({
      bind: (...args) => ({
        run: async () => {
          const text = String(sql);
          if (text.startsWith("INSERT")) {
            const [email, token, , created] = args;
            const prev = rows.get(email);
            rows.set(email, {
              token,
              confirmed_at: prev?.confirmed_at ?? null,
              created_at: prev?.created_at ?? created,
            });
          } else if (text.startsWith("UPDATE")) {
            const [at, email] = args;
            const prev = rows.get(email);
            if (prev !== undefined)
              rows.set(email, { ...prev, confirmed_at: at });
          } else if (text.startsWith("DELETE")) {
            rows.delete(args[0]);
          }
          return {};
        },
        first: async () => {
          const text = String(sql);
          if (text.includes("COUNT(*)"))
            return {
              total: [...rows.values()].filter((r) => r.confirmed_at).length,
            };
          const row = rows.get(args[0]);
          return row === undefined ? null : { ...row };
        },
      }),
    }),
  };
}

describe("mockList rail", () => {
  it("opens on localhost with the flag", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      assert.equal(
        mockList(FLAG, new Request(`http://${host}/api/collectors`)),
        true,
      );
    }
  });

  it("stays shut without the flag or off localhost", () => {
    assert.equal(
      mockList({}, new Request("http://127.0.0.1/api/collectors")),
      false,
    );
    assert.equal(
      mockList(FLAG, new Request("https://barbart.ca/api/collectors")),
      false,
    );
  });
});

describe("mock endpoint", () => {
  const endpoint = "http://127.0.0.1/api/collectors";
  const email = "fan@example.com";
  const post = (env, body) =>
    onRequestPost({ request: req(endpoint, { email, ...body }), env });
  async function count(env) {
    const res = await onRequestGet({ request: new Request(endpoint), env });
    return (await res.json()).total;
  }

  it("rejects a forged token without adding a subscriber", async () => {
    const env = { ...FLAG, DB: stubDb() };
    await post(env);
    const res = await post(env, { action: "confirm", token: "forged" });
    assert.equal(res.status, 400);
    assert.equal(await count(env), 0);
  });

  it("counts only confirmed subscribers, once each, until they leave", async () => {
    const env = { ...FLAG, DB: stubDb() };
    const join = await post(env);
    assert.equal(join.status, 201);
    const data = await join.json();
    assert.equal(data.ok, true);
    const url = new URL(data.devConfirmUrl);
    assert.ok(url.hostname === "127.0.0.1" || url.hostname === "localhost");
    assert.equal(url.searchParams.get("email"), email);
    assert.equal(await count(env), 0);
    const confirm = await post(env, {
      action: "confirm",
      token: url.searchParams.get("token"),
    });
    assert.equal(confirm.status, 200);
    assert.equal(await count(env), 1);

    const again = await post(env);
    assert.equal(again.status, 201);
    assert.deepEqual(await again.json(), { ok: true, emailed: true });
    assert.equal(await count(env), 1);
    const leave = await post(env, { action: "unsubscribe" });
    assert.equal(leave.status, 200);
    assert.equal(await count(env), 0);
  });

  it("refuses the mock off localhost even with the flag", async () => {
    const res = await onRequestPost({
      request: req("https://barbart.ca/api/collectors", {
        email: "fan@example.com",
      }),
      env: { ...FLAG, DB: stubDb() },
    });
    // A deployed site with no spam-check secret refuses before anything
    // else, mock or not.
    assert.equal(res.status, 403);
  });
});
