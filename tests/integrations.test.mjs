import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.mjs";
test("missing YouTube parent comments fail before any reply POST", async () => {
  let writes = 0; const h = harness({ fetch: async (_url, init) => { if (init.method === "POST") writes++; return Response.json({ items: [] }); } });
  const api = h.load("src/lib/google-apis.ts"); await assert.rejects(api.postYouTubeCommentReply("test", "missing-comment", "Reply"), /no longer exists/); assert.equal(writes, 0);
});
test("Gmail inbox and threads only issue read requests and decode plain text", async () => {
  const h = harness({ fetch: async (url, init) => {
    assert.notEqual(init.method, "POST");
    if (String(url).includes("messages?")) return Response.json({ messages: [{ id: "123" }] });
    const message = { id: "123", threadId: "456", snippet: "Snippet", payload: { mimeType: "text/plain", headers: [{ name: "Subject", value: "Real subject" }], body: { data: Buffer.from("Real body").toString("base64url") } } };
    return Response.json(String(url).includes("threads/") ? { messages: [message] } : message);
  } });
  const gmail = h.load("src/lib/gmail.ts"); assert.equal((await gmail.fetchInbox("test"))[0].subject, "Real subject"); assert.equal((await gmail.fetchMailThread("test", "456"))[0].text, "Real body");
});
test("paid AI quota rejects request 21 within a minute", async () => {
  const h = harness(); const access = h.load("src/lib/access.ts"); for (let i = 0; i < 20; i++) await access.requireOwner(true); await assert.rejects(access.requireOwner(true), /wait a minute/);
});
test("daily brief preparation is idempotent and never publishes or writes Calendar", async () => {
  let generations = 0; const h = harness({ modules: { "./gemini": { generateGroundedMorningBrief: async () => { generations++; return { greeting: "Hello Boss", calendarSummary: "Schedule", youtubeSummary: "Channel", marketBrief: "Brief" }; } }, "./google-apis": { fetchTodayCalendarEvents: async () => [], fetchYouTubeDashboard: async () => ({ channel: null }) } } });
  const store = h.load("src/lib/durable-store.ts"); await store.atomicDocument("tasks", () => ({ reminders: [], dailyBrief: true }), () => {});
  const tasks = h.load("src/lib/tasks.ts"); await tasks.prepareDailyBrief(); await tasks.prepareDailyBrief(); assert.equal(generations, 1); assert.match((await tasks.readTasks()).brief.text, /Hello Boss/);
});
test("scheduler rejects missing or wrong bearer secrets", async () => {
  const h = harness({ env: { CRON_SECRET: "secret-for-test" } }); const route = h.load("src/app/api/tasks/run/route.ts");
  for (const authorization of ["", "Bearer wrong", "Bearer секрет"]) { const response = await route.GET({ headers: { get: () => authorization } }); assert.equal(response.status, 401); }
  assert.equal(h.state.calls.length, 0);
});

test("Gmail errors distinguish disabled API, consent, policy and quota without exposing upstream data", async () => {
  for (const [reason, code, status] of [["SERVICE_DISABLED", "gmail_api_disabled", 403], ["insufficientPermissions", "gmail_consent_required", 401], ["domainPolicy", "gmail_policy_blocked", 403], ["rateLimitExceeded", "gmail_rate_limited", 429]]) {
    const h = harness({ fetch: async () => Response.json({ error: { message: "private upstream detail", details: [{ reason }] } }, { status: 403 }) });
    const gmail = h.load("src/lib/gmail.ts");
    await assert.rejects(gmail.fetchInbox("secret-token"), (err) => err.code === code && err.status === status && !err.message.includes("private upstream detail"));
  }
});
