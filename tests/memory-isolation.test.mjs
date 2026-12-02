import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import ts from "typescript";

test("cloud memory uses separate account keys and never exposes the old shared key anonymously", async () => {
  let email = "first@example.com";
  const urls = [];
  const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/memory-store.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const memoryModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: memoryModule, exports: memoryModule.exports, process: { cwd: () => "C:/test", env: { VERCEL: "1" } },
    fetch: async (url) => { urls.push(url); return Response.json({ result: JSON.stringify({ memories: [], watchlist: [] }) }); },
    require(name) {
      if (name === "node:fs/promises") return fs;
      if (name === "node:path") return path;
      if (name === "node:crypto") return crypto;
      if (name === "./env") return { getServerEnv: () => ({ redisUrl: "https://redis.test", redisToken: "test" }) };
      if (name === "./google-auth") return { readGoogleSession: async () => email ? { email } : null };
      throw new Error("Unexpected import " + name);
    },
  });
  await memoryModule.exports.getAllMemories();
  email = "second@example.com";
  await memoryModule.exports.getAllMemories();
  assert.notEqual(urls[0], urls[1]);
  assert.ok(urls.every((url) => !url.includes("personal_store%3Av1") && !url.includes("example.com")));
  email = null;
  assert.equal((await memoryModule.exports.getAllMemories()).length, 0);
  assert.equal(urls.length, 2);
});
