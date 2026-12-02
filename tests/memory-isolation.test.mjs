import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { harness } from "./harness.mjs";
test("cloud memory round-trips JSON, isolates accounts and refuses anonymous cloud access", async () => {
  const { load, state } = harness(); const memory = load("src/lib/memory-store.ts");
  await memory.addMemory({ content: "Owner's preference", category: "preference", source: "manual" });
  assert.equal((await memory.getAllMemories())[0].content, "Owner's preference");
  state.session = { ...state.session, email: "second@test.invalid" };
  assert.equal((await memory.getAllMemories()).length, 0);
  state.session = null; await assert.rejects(memory.getAllMemories(), /Connect Google/);
});
test("legacy double-encoded per-account memory is migrated without reading the shared v1 key", async () => {
  const { load, state } = harness(); const id = crypto.randomUUID();
  const legacyKey = "jarvis:personal_store:v2:" + crypto.createHash("sha256").update(state.session.email).digest("hex");
  state.values.set(legacyKey, JSON.stringify(JSON.stringify({ memories: [{ id, content: "Legacy fact", category: "fact", source: "manual", createdAt: "2026-12-01", updatedAt: "2026-12-01" }], watchlist: [] })));
  const memory = load("src/lib/memory-store.ts"); assert.equal((await memory.getAllMemories())[0].id, id);
  assert.ok(state.calls.every((call) => !String(call.init.body).includes("personal_store:v1")));
});
test("simultaneous memory writes do not overwrite another device and deletion wins over stale sync", async () => {
  const { load } = harness(); const memory = load("src/lib/memory-store.ts"); await memory.getAllMemories();
  await Promise.all([memory.addMemory({ content: "First device", category: "fact", source: "manual" }), memory.addMemory({ content: "Second device", category: "fact", source: "manual" })]);
  const before = await memory.getAllMemories(); assert.equal(before.length, 2);
  await memory.deleteMemory(before[0].id); await memory.syncMemories(before);
  assert.equal((await memory.getAllMemories()).length, 1);
});
test("storage failure does not report a saved memory", async () => {
  const { load, state } = harness(); const memory = load("src/lib/memory-store.ts"); await memory.getAllMemories(); state.failStorage = true;
  await assert.rejects(memory.addMemory({ content: "Must not claim success", category: "fact", source: "manual" }), /unavailable/);
});
