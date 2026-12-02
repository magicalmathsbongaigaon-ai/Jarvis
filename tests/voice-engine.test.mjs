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
function setup({ wakeWordEnabled = true, useBrowserVoice = true, voices = [{ localService: false, lang: "en-IN", name: "Remote" }, { localService: true, lang: "en-IN", name: "Device" }], deviceSpeechAvailable = true } = {}) {
  const effects = [], recognizers = [], commands = [], utterances = [], states = [], timers = new Map();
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
  const hooks = {
    useState(initial) { const index = states.length; states.push(initial); return [initial, (value) => { states[index] = value; }]; },
    useRef: (current) => ({ current }), useCallback: (callback) => callback,
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(), useEffect: (effect) => effects.push(effect),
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
    AbortController, console,
  });
  const engine = hookModule.exports.useVoiceEngine({ lang: "en-IN", wakeWordEnabled, useBrowserVoice, onCommand: (command) => commands.push(command) });
  const cleanups = effects.map((effect) => effect()).filter((cleanup) => typeof cleanup === "function");
  function advance(ms) {
    tick += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= tick) { timers.delete(id); timer.callback(); }
  }
  return { engine, advance, recognizers, commands, utterances, states, unmount: () => cleanups.forEach((cleanup) => cleanup()), visibility: (value) => { testDocument.visibilityState = value; listeners.get("visibilitychange")?.(); }, get beeps() { return beeps; }, get requests() { return requests; } };
}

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
