import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SW_SOURCE = readFileSync("public/sw.js", "utf8");

function loadSw({ outboxRows = [], fetchImpl } = {}) {
  const listeners = new Map();
  const stores = new Map();
  let dbClosed = 0;

  const openCache = (name) => {
    let entries = stores.get(name);
    if (entries === undefined) {
      entries = new Map();
      stores.set(name, entries);
    }
    return {
      async addAll(items) {
        for (const item of items) entries.set(String(item), { ok: true });
      },
      async keys() {
        return [...entries.keys()];
      },
      async put(req, res) {
        const key = typeof req === "string" ? req : req.url;
        entries.set(key, res);
      },
      async delete(req) {
        const key = typeof req === "string" ? req : req.url;
        return entries.delete(key);
      },
      async match(req) {
        const key = typeof req === "string" ? req : req.url;
        return entries.get(key);
      },
    };
  };

  const caches = {
    async open(name) {
      return openCache(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
    async match(req) {
      const key = typeof req === "string" ? req : req.url;
      for (const map of stores.values()) {
        if (map.has(key)) return map.get(key);
      }
      return undefined;
    },
  };

  const db = {
    transaction(storeName, mode) {
      const tx = {
        oncomplete: null,
        onerror: null,
        objectStore() {
          if (mode === "readonly") {
            return {
              getAll() {
                const req = { onsuccess: null, onerror: null, result: null };
                queueMicrotask(() => {
                  req.result = [...outboxRows];
                  req.onsuccess?.();
                });
                return req;
              },
            };
          }
          return {
            put(notice) {
              const i = outboxRows.findIndex((r) => r.id === notice.id);
              outboxRows[i] = notice;
              queueMicrotask(() => tx.oncomplete?.());
            },
            delete(id) {
              const idx = outboxRows.findIndex((r) => r.id === id);
              if (idx !== -1) outboxRows.splice(idx, 1);
              queueMicrotask(() => tx.oncomplete?.());
            },
          };
        },
      };
      void storeName;
      return tx;
    },
    close() {
      dbClosed += 1;
    },
  };

  const indexedDB = {
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };

  const self = {
    location: { origin: "https://barbart.ca" },
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };

  const context = {
    self,
    caches,
    indexedDB,
    URL,
    fetch:
      fetchImpl ??
      (async () => ({
        ok: true,
        status: 200,
        clone() {
          return this;
        },
      })),
  };

  vm.runInNewContext(SW_SOURCE, context);
  return {
    listeners,
    stores,
    dbClosed: () => dbClosed,
    outboxRows,
  };
}

describe("public/sw.js", () => {
  it("never caches email confirmation/goodbye or tokenized navigation URLs", () => {
    const { listeners } = loadSw();
    const onFetch = listeners.get("fetch");
    for (const url of [
      "https://barbart.ca/email/confirmed?email=a&token=secret",
      "https://barbart.ca/fr/email/goodbye?email=a&token=secret",
      "https://barbart.ca/paintings/first-thaw?token=secret",
      "https://barbart.ca/admin",
    ]) {
      let responded = false;
      onFetch({
        request: { method: "GET", mode: "navigate", url },
        respondWith() {
          responded = true;
        },
        waitUntil() {},
      });
      assert.equal(responded, false, url);
    }
  });

  it("forgets a withdrawn painting offline, but keeps it through outages", async () => {
    let status = 200;
    const { listeners } = loadSw({
      fetchImpl: async () => {
        if (!status) throw new Error("offline");
        return new Response("painting", { status });
      },
    });
    const visit = async (code) => {
      status = code;
      const waits = [];
      let response;
      listeners.get("fetch")({
        request: {
          method: "GET",
          mode: "navigate",
          url: "https://barbart.ca/fr/paintings/test?source=" + code,
        },
        respondWith(p) {
          response = p;
        },
        waitUntil(p) {
          waits.push(p);
        },
      });
      const result = await response;
      await Promise.all(waits);
      return result?.status;
    };
    for (const gone of [404, 410]) {
      await visit(200);
      await visit(503);
      assert.equal(await visit(0), 200);
      assert.equal(await visit(gone), gone);
      assert.equal(await visit(0), undefined);
    }
  });

  it("caps code asset cache size across deploys", async () => {
    const { listeners, stores } = loadSw();
    const onFetch = listeners.get("fetch");
    for (let i = 0; i < 65; i += 1) {
      const waits = [];
      let responsePromise;
      onFetch({
        request: {
          method: "GET",
          mode: "cors",
          url: `https://barbart.ca/_astro/chunk-${i}.js`,
        },
        respondWith(p) {
          responsePromise = p;
        },
        waitUntil(p) {
          waits.push(p);
        },
      });
      await responsePromise;
      await Promise.all(waits);
    }
    const codeEntries = [...stores.entries()].find(([key]) =>
      key.endsWith("-code"),
    )?.[1];
    assert.ok(codeEntries);
    assert.equal(codeEntries.size, 60);
    assert.equal(
      codeEntries.has("https://barbart.ca/_astro/chunk-0.js"),
      false,
    );
    assert.equal(
      codeEntries.has("https://barbart.ca/_astro/chunk-64.js"),
      true,
    );
  });

  it("delivers in writing order and holds back a correction through a temporary refusal", async () => {
    const sent = [];
    const { listeners, outboxRows } = loadSw({
      outboxRows: ["later", "earlier"].map((body, i) => ({
        body,
        id: i,
        thread: "first-thaw",
        path: "/api/inquiries",
        ts: Date.now() - i * 1000,
      })),
      fetchImpl: async (_, { body }) => {
        sent.push(body);
        return sent.length === 1
          ? new Response(null, { status: 429 })
          : Response.json({ ok: true }, { status: 201 });
      },
    });
    for (let i = 0; i < 2; i++) {
      let done;
      listeners.get("sync")({
        tag: "gallery-outbox",
        waitUntil(p) {
          done = p;
        },
      });
      await done;
    }
    assert.deepEqual(sent, ["earlier", "earlier", "later"]);
    assert.equal(outboxRows.length, 0);
  });

  it("keeps uncertain deliveries, removes confirmed notes and strips rejected ones", async () => {
    const replies = new Map([
      [408, new Response(null, { status: 408 })],
      [425, new Response(null, { status: 425 })],
      [429, new Response(null, { status: 429 })],
      [403, new Response(null, { status: 403 })],
      [400, new Response(null, { status: 400 })],
      [1, new Response("<html>Unavailable</html>")],
      [2, new Response("broken", { status: 201 })],
      [3, Response.json({ ok: false }, { status: 201 })],
      [4, Response.json({ ok: true }, { status: 201 })],
      [5, Response.json({ ok: true, repeat: true }, { status: 201 })],
    ]);
    const { listeners, outboxRows } = loadSw({
      outboxRows: [...replies.keys()].map((id) => ({
        id,
        path: "/api/inquiries",
        body: JSON.stringify({ id }),
        ts: Date.now(),
      })),
      fetchImpl: async (_, { body }) => replies.get(JSON.parse(body).id),
    });
    let done;
    listeners.get("sync")({
      tag: "gallery-outbox",
      waitUntil(p) {
        done = p;
      },
    });
    await done;
    assert.deepEqual(
      outboxRows.map((row) => row.id),
      [408, 425, 429, 403, 400, 1, 2, 3],
    );
    const rejected = outboxRows.find((row) => row.id === 400);
    assert.equal(rejected.notice, "rejected");
    assert.equal(rejected.body, "");
    assert.equal(outboxRows.at(-1).body, '{"id":3}');
  });

  it("closes IndexedDB and drops non-/api/ or stale outbox entries on replay", async () => {
    const fetched = [];
    const { listeners, dbClosed, outboxRows } = loadSw({
      outboxRows: [
        { id: 1, path: "https://evil.example/steal", body: "{}" },
        {
          id: 2,
          path: "/api/inquiries",
          body: "private message",
          ts: Date.now() - 31 * 24 * 60 * 60 * 1000,
        },
        { id: 3, path: "/api/inquiries", body: "{}", ts: Date.now() },
      ],
      fetchImpl: async (path) => {
        fetched.push(path);
        throw new Error("offline");
      },
    });
    const onSync = listeners.get("sync");
    let done;
    onSync({
      tag: "gallery-outbox",
      waitUntil(p) {
        done = p;
      },
    });
    await done;
    assert.deepEqual(fetched, ["/api/inquiries"]);
    assert.deepEqual(
      outboxRows.map((r) => r.id),
      [2, 3],
    );
    assert.equal(outboxRows[0].notice, "expired");
    assert.equal(outboxRows[0].body, "");
    assert.equal(dbClosed(), 1);
  });
});
