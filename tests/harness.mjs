import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
const root = new URL("../", import.meta.url);
export function harness(options = {}) {
  const state = { session: { email: "owner@test.invalid", accessToken: "test", expiresAt: Date.now() + 3600000, scopes: ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/youtube.force-ssl", "https://www.googleapis.com/auth/gmail.readonly"] }, values: new Map(), calls: [], now: Date.now(), failStorage: false, ...options.state };
  const cache = new Map();
  class Clock extends Date { constructor(value) { super(value === undefined ? state.now : value); } static now() { return state.now; } }
  const fetch = async (url, init = {}) => {
    state.calls.push({ url: String(url), init });
    if (String(url) !== "https://redis.test") { if (options.fetch) return options.fetch(url, init, state); throw new Error("Unexpected network: " + url); }
    if (state.failStorage) return new Response("Unavailable", { status: 503 });
    const args = JSON.parse(init.body); let result;
    if (args[0] === "GET") result = state.values.get(args[1]) ?? null;
    else if (args[0] === "EVAL" && args[1].startsWith("local v=")) { const old = state.values.get(args[3]) ?? null; if ((old === null && args[4] === "__nil__") || old === args[4]) { state.values.set(args[3], args[5]); result = 1; } else result = 0; }
    else if (args[0] === "EVAL" && args[1].startsWith("local n=")) { result = Number(state.values.get(args[3]) || 0) + 1; state.values.set(args[3], result); }
    else throw new Error("Unexpected Redis command " + args[0]);
    return Response.json({ result });
  };
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const entry = { exports: {} }; cache.set(file, entry);
    const source = readFileSync(new URL(file, root), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
    vm.runInNewContext(compiled, { module: entry, exports: entry.exports, require(name) {
      if (options.modules?.[name]) return options.modules[name];
      if (name === "next/server") return { NextResponse: { json: Response.json } };
      if (name === "./env" || name === "@/lib/env") return { getServerEnv: () => ({ redisUrl: "https://redis.test", redisToken: "test", sessionSecret: "audit-test-secret-only-32-characters", geminiApiKey: "test" }), getBaseUrl: async () => "https://jarvis.test" };
      if (name === "./identity" || name === "@/lib/identity") return { configuredOwner: () => "owner@test.invalid", businessStorageIdentity: () => "owner@test.invalid", isWorkspaceOwner: (email) => email?.toLowerCase() === "owner@test.invalid", isAccountAllowed: (email) => Boolean(email) };
      if (name === "./google-auth" || name === "@/lib/google-auth") return { readGoogleSession: async () => state.session, getValidGoogleAccessToken: async () => state.session ? { session: state.session, accessToken: "test" } : null, hasScope: (session, scope) => Boolean(session?.scopes?.includes(scope)) };
      if (name.startsWith("node:")) return require(name);
      let target;
      if (name.startsWith("@/")) target = "src/" + name.slice(2) + ".ts";
      else if (name.startsWith(".")) target = path.posix.normalize(path.posix.join(path.posix.dirname(file), name)) + ".ts";
      if (target) return load(target);
      return require(name);
    }, process: { env: { VERCEL: "1", NODE_ENV: "production", ...options.env }, cwd: () => "/not-used" }, fetch, Response, Request, ReadableStream, TextEncoder, TextDecoder, URL, URLSearchParams, Buffer, AbortSignal, Error, TypeError, SyntaxError, RangeError, ReferenceError, Date: Clock, console, setTimeout, clearTimeout });
    return entry.exports;
  }
  return { load, state };
}
