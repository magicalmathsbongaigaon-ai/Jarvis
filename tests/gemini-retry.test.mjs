import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { GoogleGenAI, Type } from "@google/genai";
import { readStreamedReply } from "../src/lib/chat-stream.ts";

const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/gemini.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

function mockedGemini(failures, status = 503) {
  let calls = 0;
  class TestClient extends GoogleGenAI {
    constructor(options) {
      super({ ...options, httpOptions: { ...options.httpOptions, fetch: async (url) => {
        calls++;
        if (calls <= failures) return Response.json({ error: { code: status, message: "Temporary test failure", status: status === 503 ? "UNAVAILABLE" : "PERMISSION_DENIED" } }, { status });
        const result = { candidates: [{ content: { parts: [{ text: '{"reply":"Ready, Boss.","newMemories":[]}' }] } }] };
        return String(url).includes("streamGenerateContent")
          ? new Response("data: " + JSON.stringify(result) + "\n\n", { headers: { "Content-Type": "text/event-stream" } })
          : Response.json(result);
      } } });
    }
  }
  const hookModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: hookModule, exports: hookModule.exports, process: { env: {} },
    require(name) {
      if (name === "@google/genai") return { GoogleGenAI: TestClient, Type };
      if (name === "./env") return { getServerEnv: () => ({ geminiApiKey: "test-key" }) };
      if (name === "./chat-stream") return { readStreamedReply };
      throw new Error("Unexpected import " + name);
    },
  });
  return { run: (onReply) => hookModule.exports.runJarvisChat({ message: "Hello", history: [], memories: [], clientNowIso: "2026-12-02T12:00:00Z", timezone: "Asia/Kolkata", onReply }), get calls() { return calls; } };
}

test("real SDK recovers after two transient 503 responses", async () => {
  const app = mockedGemini(2);
  assert.equal((await app.run()).reply, "Ready, Boss.");
  assert.equal(app.calls, 3);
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
