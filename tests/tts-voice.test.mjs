import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compiled = ts.transpileModule(readFileSync(new URL("../src/app/api/tts/route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function route(upstream) {
  const calls = [];
  const hookModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: hookModule, exports: hookModule.exports, Response, encodeURIComponent,
    require(name) {
      if (name === "@/lib/access") return { requireOwner: async () => ({ email: "owner@test" }), AccessError: class extends Error {} };
      if (name === "@/lib/actions") return { proposeAction: () => "test-proposal" };
      if (name === "@/lib/gmail") return {};
      if (name === "next/server") return { NextResponse: { json: Response.json } };
      if (name === "@/lib/env") return { getServerEnv: () => ({ elevenLabsApiKey: "test-key", elevenLabsVoiceId: "provided-voice" }) };
      throw new Error("Unexpected import " + name);
    },
    fetch: async (url, init) => { calls.push({ url, init }); return upstream(); },
  });
  return { post: hookModule.exports.POST, calls };
}

const request = () => new Request("http://localhost/api/tts", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Ready, Boss." }),
});

test("streams the exact configured voice", async () => {
  const app = route(() => new Response("audio", { headers: { "Content-Type": "audio/mpeg" } }));
  const response = await app.post(request());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "audio");
  assert.equal(app.calls.length, 1);
  assert.match(app.calls[0].url, /\/provided-voice\/stream\?/);
});

test("a restricted provided voice returns its error without retrying with a replacement voice", async () => {
  const app = route(() => new Response("free_users_not_allowed: creator tier required", { status: 403 }));
  const response = await app.post(request());
  assert.equal(response.status, 403);
  assert.equal(app.calls.length, 1);
  assert.match((await response.json()).error, /creator tier required/);
});
