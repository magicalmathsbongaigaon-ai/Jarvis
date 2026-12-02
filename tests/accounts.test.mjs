import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.mjs";
import vm from "node:vm";
import ts from "typescript";
import { readFileSync } from "node:fs";

test("primary admin defaults to the requested business email; optional invite list restricts friends", () => {
  const open = harness().load("src/lib/identity.ts"); assert.equal(open.configuredOwner(), "psgamezonee@gmail.com"); assert.equal(open.isAccountAllowed("friend@example.com"), true); assert.equal(open.isWorkspaceOwner("friend@example.com"), false);
  const closed = harness({ env: { JARVIS_ALLOWED_EMAILS: "friend@example.com" } }).load("src/lib/identity.ts");
  assert.equal(closed.isAccountAllowed("other@example.com"), false); assert.equal(closed.isAccountAllowed("friend@example.com"), true); assert.equal(closed.isAccountAllowed("psgamezonee@gmail.com"), true);
});
test("Google callback accepts a verified friend's account and rejects an unverified identity", async () => {
  for (const verified of [true, false]) {
    let saved;
    const google = { GOOGLE_OAUTH_STATE_COOKIE: "state", getGoogleRedirectUri: async () => "https://jarvis.test/api/auth/google/callback", readGoogleSession: async () => null, writeGoogleSessionCookie: async (value) => { saved = value; } };
    const h = harness({ modules: { "@/lib/google-auth": google, "next/headers": { cookies: async () => ({ get: () => ({ value: "nonce" }), delete() {} }) }, "next/server": { NextResponse: { redirect: (url) => Response.redirect(url, 302) } } }, fetch: async (url) => String(url).includes("oauth2.googleapis.com/token") ? Response.json({ access_token: "test", expires_in: 3600, scope: "openid email profile" }) : Response.json({ email: "friend@example.com", email_verified: verified, name: "Friend" }) });
    const callback = h.load("src/app/api/auth/google/callback/route.ts");
    const state = Buffer.from(JSON.stringify({ nonce: "nonce", returnTo: "/" })).toString("base64url");
    const response = await callback.GET({ nextUrl: new URL(`https://jarvis.test/api/auth/google/callback?code=test&state=${state}`) });
    assert.equal(Boolean(saved), verified);
    assert.match(response.headers.get("location"), verified ? /connected=1/ : /verified_google_account_required/);
    if (verified) assert.equal(saved.email, "friend@example.com");
  }
});
test("friend memory, tasks, approvals and Instagram credentials cannot access another account's state", async () => {
  const h = harness(); const memory = h.load("src/lib/memory-store.ts"), actions = h.load("src/lib/actions.ts"), tasks = h.load("src/lib/tasks.ts"), ig = h.load("src/lib/instagram.ts"), store = h.load("src/lib/durable-store.ts");
  await memory.addMemory({ content: "Owner private fact", category: "fact", source: "manual" });
  await ig.saveInstagramConnection({ token: "owner-secret", accountId: "123", username: "ps_gamezonee", expires: Date.now() + 40 * 86400000, refreshedAt: Date.now(), scopes: ["instagram_business_manage_messages"] });
  const token = await actions.proposeAction({ kind: "reminder", args: { title: "Owner reminder", due: "2030-01-01T12:00:00Z" } });
  h.state.session = { ...h.state.session, email: "friend@example.com" };
  assert.equal((await memory.getAllMemories()).length, 0); assert.equal(await ig.readInstagramConnection(), null);
  await assert.rejects(actions.executeApproved(token), /invalid/);
  await memory.addMemory({ content: "Friend private fact", category: "fact", source: "manual" });
  const friend = await actions.proposeAction({ kind: "reminder", args: { title: "Friend reminder", due: "2030-01-01T12:00:00Z" } }); await actions.executeApproved(friend);
  assert.equal((await tasks.readTasks("friend@example.com")).reminders[0].title, "Friend reminder");
  assert.equal((await tasks.readTasks("owner@test.invalid")).reminders.length, 0);
  h.state.session = { ...h.state.session, email: "owner@test.invalid" };
  assert.equal((await memory.getAllMemories())[0].content, "Owner private fact");
  assert.equal((await ig.readInstagramConnection()).username, "ps_gamezonee");
  assert.notEqual(store.documentKey("marketing", "friend@example.com"), store.documentKey("marketing", "owner@test.invalid"));
});
test("AI minute quotas are per account while the daily spending guard is shared", async () => {
  const h = harness({ env: { JARVIS_AI_DAILY_LIMIT: "25" } }), access = h.load("src/lib/access.ts");
  for (let i = 0; i < 20; i++) await access.requireOwner(true);
  await assert.rejects(access.requireOwner(true), /wait a minute/);
  h.state.session = { ...h.state.session, email: "friend@example.com" };
  for (let i = 0; i < 5; i++) await access.requireOwner(true);
  await assert.rejects(access.requireOwner(true), /daily AI request limit/);
});
test("a second account never imports old unscoped browser data", () => {
  const values = new Map([["jarvis_chat_history_v1", JSON.stringify([{ id: "private", role: "assistant", content: "Owner message" }])]]);
  const storageModule = { exports: {} }; const source = ts.transpileModule(readFileSync(new URL("../src/lib/client-storage.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(source, { module: storageModule, exports: storageModule.exports, window: {}, localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) } });
  storageModule.exports.setStorageIdentity("friend@example.com"); assert.equal(storageModule.exports.loadLocalChat().length, 0);
  storageModule.exports.setStorageIdentity("owner@test.invalid", true); assert.equal(storageModule.exports.loadLocalChat()[0].content, "Owner message");
  storageModule.exports.setStorageIdentity("friend@example.com"); assert.equal(storageModule.exports.loadLocalChat().length, 0);
});
test("daily marketing jobs run each registered account with its own identity and no account data in the cron response", async () => {
  const h = harness(), scheduler = h.load("src/lib/scheduler.ts");
  await scheduler.registerSchedule("owner@test.invalid", "instagram", true); await scheduler.registerSchedule("friend@example.com", "instagram", true);
  const seen = []; const result = await scheduler.runScheduled("instagram", async (email) => { seen.push(email); });
  assert.deepEqual(seen.sort(), ["friend@example.com", "owner@test.invalid"]); assert.equal(result.completed, 2); assert.equal(result.failed, 0); assert.equal(JSON.stringify(result).includes("@"), false);
  await scheduler.registerSchedule("friend@example.com", "instagram", false); seen.length = 0; await scheduler.runScheduled("instagram", async (email) => { seen.push(email); }); assert.deepEqual(seen, ["owner@test.invalid"]);
});
