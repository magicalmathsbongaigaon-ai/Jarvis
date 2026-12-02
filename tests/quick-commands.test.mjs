import { harness } from "./harness.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
const { resolveQuickCommand } = harness().load("src/lib/quick-commands.ts");
import { providerFailure } from "../src/lib/provider-errors.ts";

const memories = [{ content: "Boss's gamezonee website URL is psgamezonee.driveanywhere.in", updatedAt: "2026-12-02T13:00:00Z" }];

test("opens the owner's saved bare-domain website without needing an AI result", () => {
  for (const message of ["open my website", "Hey Jarvis, please open my website", "meri website kholo", "मेरी वेबसाइट खोलो"]) {
    assert.equal(resolveQuickCommand(message, memories).actionResult.url, "https://psgamezonee.driveanywhere.in/");
  }
});

test("asks for missing or ambiguous personal websites instead of guessing", () => {
  assert.equal(resolveQuickCommand("open my website").actionResult, null);
  assert.equal(resolveQuickCommand("open my website", [...memories, { content: "My website is https://another.example", updatedAt: "2026-12-02" }]).actionResult, null);
});

test("website registration makes a durable preference and newer main website wins", () => {
  const registered = resolveQuickCommand("Remember my website is https://new.example");
  assert.equal(registered.newMemories[0].content, "My main website is https://new.example/");
  assert.equal(resolveQuickCommand("open my website", [...memories, { ...registered.newMemories[0], updatedAt: "2026-12-02T14:00:00Z" }]).actionResult.url, "https://new.example/");
});

test("simple service commands and explicit links are fast, compound commands remain with AI", () => {
  assert.equal(resolveQuickCommand("open YouTube app").actionResult.url, "https://www.youtube.com/");
  assert.equal(resolveQuickCommand("open https://example.com/path?a=1").actionResult.url, "https://example.com/path?a=1");
  for (const message of ["open youtube and book a seat", "open javascript:alert(1)", "open intent://example", "open https://user:pass@example.com", "open constructor"]) assert.equal(resolveQuickCommand(message), null);
});
test("all registered app names and aliases resolve locally and explicit website requests do not prefer apps", () => {
  const { APP_SHORTCUTS } = harness().load("src/lib/app-shortcuts.ts");
  for (const app of APP_SHORTCUTS) for (const alias of app.aliases) { const command = resolveQuickCommand(`open ${alias}`); assert.equal(command.actionResult.url, app.webUrl); assert.equal(command.actionResult.preferApp, true); assert.ok(!command.reply.includes("Tap Open")); }
  assert.equal(resolveQuickCommand("open YouTube website").actionResult.preferApp, false);
});

test("raw overloaded-provider JSON becomes an actionable safe error", () => {
  const failure = providerFailure(new Error(JSON.stringify({ error: { message: JSON.stringify({ error: { code: 503, status: "UNAVAILABLE" } }) } })));
  assert.equal(failure.status, 503);
  assert.equal(failure.retryable, true);
  assert.ok(!failure.message.includes("{"));
  assert.equal(providerFailure({ status: 429 }).status, 429);
});

test("chat endpoint works for saved websites and standard links even when Gemini and Google auth are unavailable", async () => {
  let aiCalls = 0, authCalls = 0;
  const hookModule = { exports: {} };
  const compiled = ts.transpileModule(readFileSync(new URL("../src/app/api/chat/route.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(compiled, {
    module: hookModule, exports: hookModule.exports, Response, ReadableStream, TextEncoder,
    require(name) {
      if (name === "@/lib/access") return { requireOwner: async () => ({ email: "owner@test" }), AccessError: class extends Error {} };
      if (name === "@/lib/actions") return { proposeAction: () => "test-proposal" };
      if (name === "@/lib/gmail") return {};
      if (name === "next/server") return { NextResponse: { json: Response.json } };
      if (name === "@/lib/gemini") return { runJarvisChat: async () => { aiCalls++; throw new Error("503 UNAVAILABLE"); } };
      if (name === "@/lib/quick-commands") return { resolveQuickCommand };
      if (name === "@/lib/provider-errors") return { providerFailure };
      if (name === "@/lib/google-auth") return { getValidGoogleAccessToken: async () => { authCalls++; throw new Error("Offline"); } };
      if (name === "@/lib/google-apis") return {};
      if (name === "@/lib/memory-store") return { getAllMemories: async () => memories, mergeMemories: (a, b) => [...a, ...b], addMemoriesBatch: async () => [] };
      if (name === "@/lib/instagram" || name === "@/lib/marketing") return {};
        throw new Error("Unexpected import " + name);
    },
  });
  for (const message of ["open my website", "open YouTube app", "open https://example.com/"]) {
    const request = new Request("https://jarvis.test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, memories: [] }) });
    const result = await hookModule.exports.POST(request);
    assert.equal(result.status, 200);
    assert.equal((await result.json()).actionResult.type, "open_url");
  }
  assert.equal(aiCalls, 0);
  assert.equal(authCalls, 0);
  const streamed = await hookModule.exports.POST(new Request("https://jarvis.test/api/chat", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, body: JSON.stringify({ message: "open YouTube app" }) }));
  assert.match(await streamed.text(), /"type":"complete"/);
  const failed = await hookModule.exports.POST(new Request("https://jarvis.test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Explain biryani" }) }));
  assert.equal(failed.status, 503);
  assert.match((await failed.json()).error, /temporarily busy/);
  const failedStream = await hookModule.exports.POST(new Request("https://jarvis.test/api/chat", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, body: JSON.stringify({ message: "Explain biryani" }) }));
  const failure = JSON.parse((await failedStream.text()).trim());
  assert.equal(failure.type, "error");
  assert.match(failure.error, /temporarily busy/);
  assert.ok(!failure.error.includes("503 UNAVAILABLE"));
});
