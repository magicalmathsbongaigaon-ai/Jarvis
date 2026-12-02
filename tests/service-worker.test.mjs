import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
function worker(overrides = {}) {
  const handlers = {};
  const context = { URL, Response, self: { location: { origin: "https://jarvis.test" }, addEventListener(name, handler) { handlers[name] = handler; }, clients: { claim: async () => {} } }, ...overrides };
  vm.runInNewContext(source, context);
  return handlers;
}

test("API, OAuth, external resources and RSC responses bypass the cache", () => {
  const handlers = worker();
  for (const [url, method] of [["https://jarvis.test/api/chat", "POST"], ["https://jarvis.test/api/auth/google", "GET"], ["https://outside.test/file", "GET"], ["https://jarvis.test/workspace?_rsc=1", "GET"]]) {
    handlers.fetch({ request: { url, method, mode: "cors" }, respondWith() { assert.fail("Must stay network-only"); } });
  }
});

test("offline navigation returns a real offline response", async () => {
  const handlers = worker({ fetch: async () => { throw new Error("offline"); }, caches: { match: async () => new Response("Standing by, Boss.") } });
  let result;
  handlers.fetch({ request: { url: "https://jarvis.test/", method: "GET", mode: "navigate" }, respondWith(promise) { result = promise; } });
  assert.equal(await (await result).text(), "Standing by, Boss.");
});

test("upgrading Jarvis keeps other applications' caches", async () => {
  const deleted = [];
  const handlers = worker({ caches: { keys: async () => ["jarvis-shell-v1", "jarvis-static-v2", "jarvis-static-v3", "another-app"], delete: async (key) => deleted.push(key) } });
  let activation;
  handlers.activate({ waitUntil(promise) { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, ["jarvis-shell-v1", "jarvis-static-v2"]);
});
