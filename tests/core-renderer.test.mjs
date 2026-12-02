import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { JARVIS_THEMES } from "../src/lib/appearance.ts";
const source = ts.transpileModule(readFileSync(new URL("../src/components/JarvisCore.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function scene(state, selectedTheme, reduced = false) {
  const effects = [], frames = new Map(), colors = [], points = [];
  let next = 0, disconnected = 0;
  const context = new Proxy({}, { get(target, key) { if (key in target) return target[key]; if (String(key).startsWith("create")) return () => ({ addColorStop() {} }); return (...args) => { if (["moveTo", "lineTo", "arc", "ellipse"].includes(key)) points.push(...args.filter((arg) => typeof arg === "number")); if (key === "stroke") colors.push(target.strokeStyle); }; } });
  const canvas = { getContext: () => context, getBoundingClientRect: () => ({ width: 390 }), width: 0, height: 0 };
  const item = { exports: {} };
  const hooks = { useRef: (initial) => ({ current: initial === null ? canvas : initial }), useEffect: (effect) => effects.push(effect) };
  const runtime = { jsx: (_type, props) => props, jsxs: (_type, props) => props };
  vm.runInNewContext(source, { module: item, exports: item.exports, require: (name) => name === "react" ? hooks : runtime, window: { matchMedia: (query) => ({ matches: query.includes("reduced") ? reduced : true }), devicePixelRatio: 3 }, document: { documentElement: {}, visibilityState: "visible" }, getComputedStyle: () => ({ getPropertyValue: (name) => name === "--jarvis-primary" ? selectedTheme.primary : selectedTheme.secondary }), MutationObserver: class { observe() {} disconnect() { disconnected++; } }, ResizeObserver: class { observe() {} disconnect() { disconnected++; } }, requestAnimationFrame: (callback) => { const id = ++next; frames.set(id, callback); return id; }, cancelAnimationFrame: (id) => frames.delete(id) });
  item.exports.JarvisCore({ state, audioLevel: .8, onClick() {} }); const cleanups = effects.map((effect) => effect()).filter(Boolean);
  const [id, draw] = [...frames][0]; frames.delete(id); draw(1000);
  return { colors, points, canvas, cleanup: () => cleanups.forEach((cleanup) => cleanup()), frames, disconnected: () => disconnected };
}
test("every core state renders finite spherical geometry in every existing theme", () => {
  for (const theme of JARVIS_THEMES) for (const state of ["idle", "armed", "listening", "thinking", "speaking", "searching", "executing", "error"]) {
    const result = scene(state, theme); assert.ok(result.points.length > 1000); assert.ok(result.points.every(Number.isFinite)); assert.ok(result.colors.every((color) => typeof color === "string" ? !color.includes("NaN") : typeof color.addColorStop === "function")); assert.equal(result.canvas.width, 780); result.cleanup();
  }
});
test("core releases animation frames and observers, including reduced-motion mode", () => {
  const result = scene("speaking", JARVIS_THEMES[0], true); result.cleanup(); assert.equal(result.frames.size, 0); assert.equal(result.disconnected(), 2);
});
