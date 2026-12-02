import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { GoogleGenAI, Type } from "@google/genai";
import { readStreamedReply } from "../src/lib/chat-stream.ts";

const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/gemini.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

function mockedGemini(failures, status = 503, responseOverride) {
  let calls = 0;
  class TestClient extends GoogleGenAI {
    constructor(options) {
      super({ ...options, httpOptions: { ...options.httpOptions, fetch: async (url) => {
        calls++;
        if (calls <= failures) return Response.json({ error: { code: status, message: "Temporary test failure", status: status === 503 ? "UNAVAILABLE" : "PERMISSION_DENIED" } }, { status });
        const result = responseOverride || { candidates: [{ content: { parts: [{ text: '{"reply":"Ready, Boss.","newMemories":[]}' }] } }] };
        return String(url).includes("streamGenerateContent")
          ? new Response("data: " + JSON.stringify(result) + "\n\n", { headers: { "Content-Type": "text/event-stream" } })
          : Response.json(result);
      } } });
    }
  }
  const hookModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: hookModule, exports: hookModule.exports, process: { env: {} }, URL,
    require(name) {
      if (name === "@google/genai") return { GoogleGenAI: TestClient, Type };
      if (name === "./env") return { getServerEnv: () => ({ geminiApiKey: "test-key" }) };
      if (name === "./chat-stream") return { readStreamedReply };
      throw new Error("Unexpected import " + name);
    },
  });
  return { insights: (params) => hookModule.exports.generateYouTubeInsights(params), run: (onReply, extra = {}) => hookModule.exports.runJarvisChat({ message: "Hello", history: [], memories: [], clientNowIso: "2026-12-02T12:00:00Z", timezone: "Asia/Kolkata", onReply, ...extra }), get calls() { return calls; } };
}

test("research returns an in-chat answer, deduplicated safe sources and search suggestions without actions", async () => {
  const app = mockedGemini(0, 503, { candidates: [{ content: { parts: [{ text: "Here is today's answer, Boss." }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.com", title: "Source" } }, { web: { uri: "https://example.com", title: "Duplicate" } }, { web: { uri: "javascript:alert(1)", title: "Unsafe" } }], searchEntryPoint: { renderedContent: "<div>Google suggestions</div>" } } }] });
  const replies = [];
  const result = await app.run((reply) => replies.push(reply), { research: true, message: "What is the latest news?" });
  assert.equal(result.reply, "Here is today's answer, Boss.");
  assert.equal(result.sources.length, 1);
  assert.equal(result.searchSuggestions, "<div>Google suggestions</div>");
  assert.equal(result.openUrl, undefined);
  assert.equal(result.calendarAction, undefined);
  assert.deepEqual(replies, [result.reply]);
});

test("research never labels a source-free answer as live verified", async () => {
  const app = mockedGemini(0, 503, { candidates: [{ content: { parts: [{ text: "A general answer." }] } }] });
  const replies = [];
  const result = await app.run((reply) => replies.push(reply), { research: true });
  assert.match(result.reply, /Live sources were not returned/);
  assert.equal(replies[0], result.reply);
});

test("real SDK recovers after two transient 503 responses", async () => {
  const app = mockedGemini(2);
  assert.equal((await app.run()).reply, "Ready, Boss.");
  assert.equal(app.calls, 3);
});

test("YouTube reply drafts retain only real comment IDs and restore the real author and text", async () => {
  const drafts = [{ commentId: "invented-id", draftReply: "Wrong" }, { commentId: "real-id", videoTitle: "Invented", originalAuthor: "Fake", originalComment: "Fake", draftReply: " Thanks! " }, { commentId: "real-id", draftReply: "Duplicate" }];
  const app = mockedGemini(0, 503, { candidates: [{ content: { parts: [{ text: JSON.stringify({ videoIdeas: [], commentDrafts: drafts }) }] } }] });
  const result = await app.insights({ channel: { title: "Test" }, videos: [], memories: [], comments: [{ id: "real-id", authorName: "Actual author", text: "Actual comment", videoTitle: "Actual video" }] });
  assert.equal(result.commentDrafts.length, 1); assert.equal(result.commentDrafts[0].commentId, "real-id"); assert.equal(result.commentDrafts[0].originalAuthor, "Actual author"); assert.equal(result.commentDrafts[0].originalComment, "Actual comment");
});

test("real SDK stops after three failed attempts and does not retry forbidden requests", async () => {
  const unavailable = mockedGemini(10);
  await assert.rejects(unavailable.run());
  assert.equal(unavailable.calls, 3);
  const forbidden = mockedGemini(10, 403);
  await assert.rejects(forbidden.run());
  assert.equal(forbidden.calls, 1);
});

test("streaming retries before output and delivers the reply only once", async () => {
  const app = mockedGemini(2);
  const replies = [];
  assert.equal((await app.run((reply) => replies.push(reply))).reply, "Ready, Boss.");
  assert.equal(app.calls, 3);
  assert.deepEqual(replies, ["Ready, Boss."]);
});
