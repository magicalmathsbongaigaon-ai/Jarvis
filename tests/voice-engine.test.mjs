import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";

const compiled = ts.transpileModule(readFileSync(new URL("../src/hooks/useVoiceEngine.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

// Run the real hook's event handlers against a controlled speech recognizer.
// Browser recognition timing itself requires a microphone/device test.
function setup({ wakeWordEnabled = true, conversationEnabled = false, useBrowserVoice = true, voices = [{ localService: false, lang: "en-IN", name: "Remote" }, { localService: true, lang: "en-IN", name: "Device" }], deviceSpeechAvailable = true, paused = false, blockedReason } = {}) {
  const recognizers = [], commands = [], utterances = [], states = [], timers = new Map();
  const listeners = new Map();
  const testDocument = { visibilityState: "visible", addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: (name) => listeners.delete(name) };
  let tick = 0, nextTimer = 0, beeps = 0, requests = 0;
  class Recognizer {
    constructor() { recognizers.push(this); }
    start() { this.started = true; this.onstart?.(); }
    abort() { this.aborted = true; }
    result(text, isFinal = false) {
      this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: text }, isFinal }] });
    }
  }
  class AudioContext {
    state = "running"; currentTime = 0; destination = {};
    createOscillator() { return { frequency: {}, connect() {}, disconnect() {}, start() { beeps++; }, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  const synth = { getVoices: () => voices, cancel() {}, speak(utterance) { utterances.push(utterance); } };
  let cursor = 0, dirty = false; const slots = [], pendingEffects = [];
  const changed = (a, b) => !a || a.length !== b.length || b.some((v, i) => !Object.is(v, a[i]));
  const hooks = {
    useState(initial) { const slot = cursor++; if (!slots[slot]) { const index = states.length; states.push(initial); slots[slot] = { index }; } const index = slots[slot].index; return [states[index], (value) => { const next = typeof value === "function" ? value(states[index]) : value; if (!Object.is(next, states[index])) { states[index] = next; dirty = true; } }]; },
    useRef(current) { const slot = cursor++; return slots[slot] ||= { current }; },
    useCallback(callback, deps) { const slot = cursor++; if (changed(slots[slot]?.deps, deps)) slots[slot] = { deps, callback }; return slots[slot].callback; },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(), useEffect(effect, deps) { const slot = cursor++; if (changed(slots[slot]?.deps, deps)) { pendingEffects.push(() => { slots[slot]?.cleanup?.(); slots[slot] = { deps, cleanup: effect() }; }); } },
  };
  const hookModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: hookModule, exports: hookModule.exports, require: (name) => { assert.equal(name, "react"); return hooks; },
    window: { SpeechRecognition: Recognizer, AudioContext, addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: (name) => listeners.delete(name), ...(deviceSpeechAvailable ? { speechSynthesis: synth } : {}) },
    document: testDocument,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    fetch: async () => { requests++; throw new Error("Unexpected network request"); },
    setTimeout: (callback, delay = 0) => { const id = ++nextTimer; timers.set(id, { callback, at: tick + delay }); return id; },
    clearTimeout: (id) => timers.delete(id), requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    AbortController, console, queueMicrotask,
  });
  let engine;
  function render() { cursor = 0; dirty = false; engine = hookModule.exports.useVoiceEngine({ lang: "en-IN", wakeWordEnabled, conversationEnabled, useBrowserVoice, paused, blockedReason, onCommand: (command) => commands.push(command) }); pendingEffects.splice(0).forEach((run) => run()); }
  render();
  function rerender() { for (let i = 0; dirty && i < 20; i++) render(); }
  function advance(ms) {
    tick += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= tick) { timers.delete(id); timer.callback(); }
  }
  return { get engine() { return engine; }, rerender, advance, recognizers, commands, utterances, states, unmount: () => slots.forEach((slot) => slot?.cleanup?.()), visibility: (value) => { testDocument.visibilityState = value; listeners.get("visibilitychange")?.(); }, get beeps() { return beeps; }, get requests() { return requests; } };
}

test("a spoken question accepts a follow-up without another wake phrase and waits through pauses", async () => {
  const app = setup({ conversationEnabled: true });
  app.advance(20);
  await app.engine.speak("What would you like to do next, Boss?");
  app.utterances[0].onend();
  app.visibility("visible");
  const rec = app.recognizers.at(-1);
  rec.result("I want to plan", true);
  app.advance(1200);
  assert.deepEqual(app.commands, []);
  rec.result("a trip");
  app.advance(2000);
  assert.deepEqual(app.commands, [], "An unfinished interim must not submit an earlier final");
  rec.result("a trip tomorrow", true);
  app.advance(1799);
  assert.deepEqual(app.commands, []);
  app.advance(1);
  assert.deepEqual(app.commands, ["I want to plan a trip tomorrow"]);
});

test("direct conversation collects multiple final segments even when recognition ends", () => {
  const app = setup({ conversationEnabled: true });
  app.engine.startDirectListening();
  const rec = app.recognizers.at(-1);
  rec.result("Please explain", true);
  app.advance(700);
  rec.result("how this works", true);
  rec.onend();
  app.advance(1800);
  assert.deepEqual(app.commands, ["Please explain how this works"]);
});

test("ending a conversation discards pending speech and idle timeout restores wake-only mode", async () => {
  const app = setup({ conversationEnabled: true });
  app.advance(20);
  app.engine.armFollowUp();
  app.recognizers.at(-1).result("not finished", true);
  app.engine.endConversation();
  app.advance(1800);
  assert.deepEqual(app.commands, []);
  app.engine.armFollowUp();
  app.advance(20000);
  app.recognizers.at(-1).result("ambient room speech", true);
  app.advance(1800);
  assert.deepEqual(app.commands, []);
});

test("a hidden document cannot restart direct microphone capture", () => {
  const app = setup({ conversationEnabled: true });
  app.visibility("hidden");
  app.engine.startDirectListening();
  assert.equal(app.recognizers.length, 0);
});

test("finishing a reply requests a follow-up window even when wake phrases are OFF", async () => {
  const app = setup({ wakeWordEnabled: false, conversationEnabled: true });
  await app.engine.speak("Which option would you like, Boss?"); app.utterances[0].onend(); assert.equal(app.states[6], true);
  app.advance(20000); assert.equal(app.states[6], false);
});

test("spoken stop exits direct conversation instead of capturing the next sentence", () => {
  const app = setup({ conversationEnabled: true });
  app.engine.startDirectListening();
  const direct = app.recognizers.at(-1);
  direct.result("stop listening", true);
  app.advance(1800);
  assert.equal(direct.aborted, true);
  app.advance(120);
  const wake = app.recognizers.at(-1);
  wake.result("background conversation", true);
  app.advance(1800);
  assert.deepEqual(app.commands, []);
});

test("wake acknowledgement occurs on interim speech without sending an unfinished command", () => {
  const app = setup();
  app.engine.prepareVoice();
  app.advance(20);
  const rec = app.recognizers[0];
  rec.result("Hey Jarvis");
  assert.equal(app.beeps, 1);
  assert.equal(app.states[0], true);
  rec.result("Hey Jarvis open");
  assert.equal(app.beeps, 1);
  assert.deepEqual(app.commands, []);
  rec.result("Hey Jarvis open my website", true);
  assert.deepEqual(app.commands, ["open my website"]);
  assert.equal(rec.aborted, true);
  rec.result("Hey Jarvis open my website", true);
  assert.equal(app.commands.length, 1);
});

test("separate wake phrase and command work, including Hindi wake phrase", () => {
  const app = setup();
  app.advance(20);
  app.recognizers[0].result("हे जार्विस", true);
  assert.deepEqual(app.commands, []);
  app.recognizers[0].result("मेरी वेबसाइट खोलो", true);
  assert.deepEqual(app.commands, ["मेरी वेबसाइट खोलो"]);
});

test("direct command rearms wake listening even when no reply audio is played", () => {
  const app = setup();
  app.advance(20);
  app.engine.startDirectListening();
  const direct = app.recognizers.at(-1);
  assert.equal(direct.continuous, false);
  direct.result("hello", true);
  assert.deepEqual(app.commands, ["hello"]);
  app.advance(120);
  assert.notEqual(app.recognizers.at(-1), direct);
  assert.equal(app.recognizers.at(-1).continuous, true);
  app.recognizers.at(-1).result("hey jarvis ready", true);
  assert.deepEqual(app.commands, ["hello", "ready"]);
});

test("fast voice uses device speech immediately without a TTS request", async () => {
  const app = setup();
  await app.engine.speak("Ready, Boss.");
  assert.equal(app.requests, 0);
  assert.equal(app.utterances.length, 1);
  assert.equal(app.utterances[0].voice.name, "Device");
  assert.equal(app.states[1], true);
  app.engine.stopSpeaking();
  app.utterances[0].onstart(); // Late callback must not resurrect cancelled audio.
  assert.equal(app.states[1], false);
});

test("permission denial stops the automatic restart loop", () => {
  const app = setup();
  app.advance(20);
  const rec = app.recognizers[0];
  rec.onerror({ error: "not-allowed" });
  rec.onend();
  app.advance(1000);
  assert.equal(app.recognizers.length, 1);
});

test("a provided-voice failure reports an error without substituting device speech", async () => {
  const app = setup({ useBrowserVoice: false });
  await app.engine.speak("Use my provided voice.");
  assert.equal(app.requests, 1);
  assert.equal(app.utterances.length, 0);
  assert.equal(app.states[1], false);
  assert.ok(app.states[4], "A visible voice error is required");
});

test("free speech prefers a local male voice in the selected language", async () => {
  const app = setup({ voices: [
    { localService: true, lang: "en-IN", name: "Microsoft Heera" },
    { localService: true, lang: "fr-FR", name: "Thomas" },
    { localService: false, lang: "en-GB", name: "Google UK English Male" },
    { localService: true, lang: "en-GB", name: "Microsoft George" },
  ] });
  await app.engine.speak("Ready, Boss.");
  assert.equal(app.utterances[0].voice.name, "Microsoft George");
  assert.equal(app.utterances[0].pitch, 0.85);
  assert.equal(app.requests, 0);
});

test("free speech never calls paid TTS when device speech is unsupported", async () => {
  const app = setup({ deviceSpeechAvailable: false });
  await app.engine.speak("Ready, Boss.");
  assert.equal(app.requests, 0);
  assert.equal(app.utterances.length, 0);
  assert.match(app.states[4], /unavailable/);
});

test("an initially empty voice catalog can still use the device default", async () => {
  const app = setup({ voices: [] });
  await app.engine.speak("Ready, Boss.");
  assert.equal(app.utterances.length, 1);
  assert.equal(app.requests, 0);
});

test("wake listening resumes when the foreground screen returns", () => {
  const app = setup();
  app.advance(20);
  assert.equal(app.states[5], true);
  app.visibility("hidden");
  assert.equal(app.recognizers[0].aborted, true);
  assert.equal(app.states[5], false);
  app.visibility("visible");
  assert.equal(app.recognizers.length, 2);
  assert.equal(app.states[5], true);
});

test("returning to the app respects wake OFF and microphone denial", () => {
  const off = setup({ wakeWordEnabled: false });
  off.advance(20);
  off.visibility("hidden"); off.visibility("visible");
  assert.equal(off.recognizers.length, 0);
  const blocked = setup(); blocked.advance(20);
  blocked.recognizers[0].onerror({ error: "not-allowed" });
  blocked.visibility("hidden"); blocked.visibility("visible");
  assert.equal(blocked.recognizers.length, 1);
});

test("leaving the Core screen releases its microphone and restart timers", () => {
  const app = setup(); app.advance(20);
  const rec = app.recognizers[0];
  rec.onend();
  app.unmount();
  app.advance(1000);
  assert.equal(rec.aborted, true);
  assert.equal(rec.onresult, null);
  assert.equal(app.recognizers.length, 1);
});

test("React follow-up state changes do not abort an active wake command", () => {
  const app = setup({ conversationEnabled: true }); app.advance(20); app.rerender();
  const rec = app.recognizers.at(-1); rec.result("hey jarvis tell me", true); app.rerender();
  assert.notEqual(rec.aborted, true); rec.result("about tomorrow", true); app.rerender(); app.advance(1800);
  assert.deepEqual(app.commands, ["tell me about tomorrow"]);
});
test("paused mobile mic explains the account gate instead of silently ignoring taps", () => {
  const app = setup({ paused: true, blockedReason: "Connect Google on this phone." });
  app.engine.startDirectListening(); assert.equal(app.states[4], "Connect Google on this phone."); assert.equal(app.recognizers.length, 0);
});

test("direct listening with wakeWordEnabled=false still detects commands across follow-up rerenders and stops on tap", () => {
  const app = setup({ wakeWordEnabled: false, conversationEnabled: true });
  app.engine.startDirectListening();
  app.rerender();
  assert.equal(app.states[0], true);
  const rec = app.recognizers.at(-1);
  rec.result("open my calendar", true);
  app.rerender();
  assert.notEqual(rec.aborted, true);
  app.advance(1800);
  assert.deepEqual(app.commands, ["open my calendar"]);
  app.rerender();

  // Tapping mic during open follow-up window stops listening cleanly
  app.engine.startDirectListening();
  app.rerender();
  assert.equal(app.states[0], false);

  // Tapping mic again resumes direct listening
  app.engine.startDirectListening();
  app.rerender();
  assert.equal(app.states[0], true);
});

test("Hinglish TTS normalizes markdown and prefers Indian voice with natural cadence", async () => {
  const app = setup({
    voices: [
      { localService: true, lang: "en-US", name: "Microsoft David" },
      { localService: true, lang: "en-IN", name: "Microsoft Ravi" },
    ],
  });
  await app.engine.speak("**Kal** 4 baje meeting set kar di hai, Boss.");
  assert.equal(app.utterances[0].voice.name, "Microsoft Ravi");
  assert.equal(app.utterances[0].lang, "en-IN");
  assert.ok(!app.utterances[0].text.includes("**"));
  assert.ok(app.utterances[0].rate <= 1.0);
});
