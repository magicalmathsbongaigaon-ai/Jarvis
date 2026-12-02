import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";

test("corrupt stored data cannot crash chat, memory, watchlist or source rendering", () => {
  const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/client-storage.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  let value = '{}';
  const storageModule = { exports: {} };
  vm.runInNewContext(compiled, { module: storageModule, exports: storageModule.exports, window: {}, localStorage: { getItem: () => value } });
  for (value of ['{}', 'null', '42', '[null,{},false]', '{invalid']) {
    assert.equal(storageModule.exports.loadLocalMemories().length, 0);
    assert.equal(storageModule.exports.loadLocalChat().length, 0);
    assert.ok(storageModule.exports.loadLocalWatchlist().length > 0);
  }
  value = JSON.stringify([{ id: "reply", role: "assistant", content: "Ready", sources: [null, { uri: 12 }, { title: "Source", uri: "https://example.com" }], searchSuggestions: {} }]);
  const messages = storageModule.exports.loadLocalChat();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].sources.length, 1);
  assert.equal(messages[0].searchSuggestions, undefined);
});
