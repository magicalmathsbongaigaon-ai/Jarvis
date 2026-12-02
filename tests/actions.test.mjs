import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.mjs";
function setup() { let writes = 0; const api = { createGoogleCalendarEvent: async () => { writes++; return { summary: "Approved meeting", htmlLink: "https://calendar.google.com/" }; }, postYouTubeCommentReply: async () => { writes++; return {}; } }; const h = harness({ modules: { "./google-apis": api } }); return { ...h, actions: h.load("src/lib/actions.ts"), get writes() { return writes; } }; }
const event = { title: "Approved meeting", startIso: "2026-12-10T10:00:00+05:30", endIso: "2026-12-10T11:00:00+05:30", timeZone: "Asia/Kolkata" };
test("proposals perform no writes; approval executes once and replay returns the existing receipt", async () => {
  const app = setup(); const token = await app.actions.proposeAction({ kind: "calendar", args: event }); assert.equal(app.writes, 0);
  assert.equal((await app.actions.executeApproved(token)).status, "done"); await app.actions.executeApproved(token); assert.equal(app.writes, 1);
});
test("tampered and expired approval tokens cannot execute", async () => {
  const app = setup(); const token = await app.actions.proposeAction({ kind: "calendar", args: event });
  await assert.rejects(app.actions.executeApproved(token.slice(0, 10) + "XXXXX" + token.slice(15)), /invalid/);
  app.state.now += 601000; await assert.rejects(app.actions.executeApproved(token), /expired/); assert.equal(app.writes, 0);
});
test("parallel approvals for the same action cannot duplicate a write", async () => {
  const app = setup(); const token = await app.actions.proposeAction({ kind: "calendar", args: event }); await Promise.allSettled([app.actions.executeApproved(token), app.actions.executeApproved(token)]); assert.equal(app.writes, 1);
});

test("memory deletion waits for approval and a changed record invalidates the reviewed content", async () => {
  const h = harness(); const memory = h.load("src/lib/memory-store.ts"); const actions = h.load("src/lib/actions.ts");
  const item = await memory.addMemory({ content: "Reviewed memory", category: "fact", source: "manual" });
  const token = await actions.proposeAction({ kind: "memory-delete", args: { id: item.id, content: item.content } }); assert.equal((await memory.getAllMemories()).length, 1);
  await memory.updateMemory(item.id, { content: "Newer content" }); await assert.rejects(actions.executeApproved(token), /changed/); assert.equal((await memory.getAllMemories()).length, 1);
  const fresh = await actions.proposeAction({ kind: "memory-delete", args: { id: item.id, content: "Newer content" } }); await actions.executeApproved(fresh); assert.equal((await memory.getAllMemories()).length, 0);
});
test("non-boolean approval and anonymous AI requests are rejected before tools run", async () => {
  const h = harness(); const route = h.load("src/app/api/actions/route.ts"); const response = await route.POST(new Request("https://jarvis.test/api/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved: "false", token: "x" }) })); assert.equal(response.status, 400);
  h.state.session = null; const chat = h.load("src/app/api/chat/route.ts"); const blocked = await chat.POST(new Request("https://jarvis.test/api/chat", { method: "POST", body: JSON.stringify({ message: "hello" }) })); assert.equal(blocked.status, 401); assert.equal(h.state.calls.length, 0);
});
