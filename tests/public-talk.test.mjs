import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.mjs";
const request = (body, headers = {}) => new Request("https://jarvis.test/api/talk", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
test("guest voice conversation works without Google login and never reads private storage or extracts memories", async () => {
  let received;
  const h = harness({ state: { session: null }, modules: { "@/lib/gemini": { runPublicTalk: async (...args) => { received = args; return { reply: "Of course, Boss. Tell me more.", sources: [] }; } } } });
  const api = h.load("src/app/api/talk/route.ts"); const response = await api.POST(request({ message: "Let's talk", history: [{ role: "user", content: "Hello" }], memories: [{ content: "Must never reach AI" }], approved: true, token: "fake" }));
  assert.equal(response.status, 200); const body = await response.json(); assert.equal(body.reply, "Of course, Boss. Tell me more."); assert.deepEqual(body.extractedMemories, []); assert.equal(body.actionResult, null);
  assert.equal(JSON.stringify(received).includes("Must never reach AI"), false);
  assert.equal(h.state.calls.some((call) => call.init.body?.includes?.('"GET"')), false, "Guest talk must not read any personal storage");
});
test("guest app commands work without AI credentials, OAuth, quota calls or saved-account data", async () => {
  const h = harness({ state: { session: null } }), api = h.load("src/app/api/talk/route.ts");
  const response = await api.POST(request({ message: "open Instagram" })); assert.equal(response.status, 200); assert.equal((await response.json()).actionResult.url, "https://www.instagram.com/"); assert.equal(h.state.calls.length, 0);
  const memory = await api.POST(request({ message: "my website is https://example.com" })); assert.match((await memory.json()).reply, /Sign in/); assert.equal(h.state.calls.length, 0);
});
test("public talk rate-limits guests, rejects cross-site use and caps input", async () => {
  const h = harness({ state: { session: null }, modules: { "@/lib/gemini": { runPublicTalk: async () => ({ reply: "Ready" }) } } }), api = h.load("src/app/api/talk/route.ts");
  for (let i = 0; i < 8; i++) assert.equal((await api.POST(request({ message: "Hello" }))).status, 200);
  assert.equal((await api.POST(request({ message: "Hello" }))).status, 429);
  assert.equal((await api.POST(request({ message: "Hello" }, { origin: "https://evil.test" }))).status, 403);
  assert.equal((await api.POST(request({ message: "a".repeat(4001) }))).status, 400);
});
test("opening public conversation does not open authenticated private tools", async () => {
  const h = harness({ state: { session: null } });
  assert.equal((await h.load("src/app/api/chat/route.ts").POST(request({ message: "read my emails" }))).status, 401);
  assert.equal((await h.load("src/app/api/instagram/route.ts").GET({ nextUrl: new URL("https://jarvis.test/api/instagram") })).status, 401);
  assert.equal((await h.load("src/app/api/actions/route.ts").POST(request({ approved: true, token: "fake" }))).status, 401);
});
