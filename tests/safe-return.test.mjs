import { test } from "node:test";
import assert from "node:assert/strict";
import { safeReturnPath } from "../src/lib/safe-return.ts";

test("OAuth return accepts local paths and rejects external and backslash redirects", () => {
  for (const value of ["//evil.example", "/\\evil.example", "https://evil.example", null, {}, "/\n/evil.example"]) assert.equal(safeReturnPath(value), "/workspace");
  assert.equal(safeReturnPath("/memory?tab=tasks#saved"), "/memory?tab=tasks#saved");
  assert.equal(safeReturnPath("/"), "/");
});
