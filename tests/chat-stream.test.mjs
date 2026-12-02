import { test } from "node:test";
import assert from "node:assert/strict";
import { readChatResponse, readStreamedReply } from "../src/lib/chat-stream.ts";

test("reply waits for a complete escaped JSON string", () => {
  assert.equal(readStreamedReply('{"reply":"Hello \\u09'), null);
  assert.equal(readStreamedReply('{"reply":"Hello \\u092c\\u0949\\u0938 \\"ready\\"",'), 'Hello बॉस "ready"');
  assert.equal(readStreamedReply('{"reply":"incomplete'), null);
  assert.equal(readStreamedReply('{"reply":"escaped backslash \\\\"'), "escaped backslash \\");
});

test("reply reaches the UI before persistence completes, without duplicate speech", async () => {
  let controller;
  const body = new ReadableStream({ start(c) { controller = c; } });
  const seen = [];
  const pending = readChatResponse(new Response(body, { headers: { "Content-Type": "application/x-ndjson" } }), (reply) => seen.push(reply));
  controller.enqueue(new TextEncoder().encode('{"type":"reply","reply":"Ready, Boss."}\n'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, ["Ready, Boss."]);
  controller.enqueue(new TextEncoder().encode('{"type":"complete","data":{"reply":"Ready, Boss.","savedMemories":[]}}\n'));
  controller.close();
  assert.equal((await pending).reply, "Ready, Boss.");
  assert.equal(seen.length, 1);
});

test("handles UTF-8 characters split across network chunks and final line without newline", async () => {
  const bytes = new TextEncoder().encode('{"type":"reply","reply":"नमस्ते बॉस 🚀"}\n{"type":"complete","data":{"ok":true}}');
  const body = new ReadableStream({ start(c) { for (const byte of bytes) c.enqueue(Uint8Array.of(byte)); c.close(); } });
  const seen = [];
  assert.deepEqual(await readChatResponse(new Response(body, { headers: { "Content-Type": "application/x-ndjson" } }), (reply) => seen.push(reply)), { ok: true });
  assert.deepEqual(seen, ["नमस्ते बॉस 🚀"]);
});

test("reports provider errors and truncated streams instead of claiming success", async () => {
  const make = (body) => new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
  await assert.rejects(readChatResponse(make('{"type":"error","error":"Rate limit"}\n'), () => {}), /Rate limit/);
  await assert.rejects(readChatResponse(make('{"type":"reply","reply":"Hello"}\n'), () => {}), /interrupted/);
});

test("keeps legacy JSON clients and HTTP errors working", async () => {
  assert.deepEqual(await readChatResponse(Response.json({ reply: "Hello" }), () => {}), { reply: "Hello" });
  await assert.rejects(readChatResponse(Response.json({ error: "Message is required." }, { status: 400 }), () => {}), /Message is required/);
});
