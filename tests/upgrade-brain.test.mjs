import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.mjs";
import { JARVIS_THEMES, resolveTheme } from "../src/lib/appearance.ts";
import { deriveJarvisMachineState } from "../src/lib/state-machine.ts";

const hBase = harness();
const { extractTextFromHtml, validateSafePublicHttpsUrl } = hBase.load("src/lib/web-intel.ts");
const { findCalendarConflicts, suggestAvailableSlots } = hBase.load("src/lib/google-apis.ts");
const { validateEmailDraft } = hBase.load("src/lib/gmail.ts");

test("all 8 required themes exist with Electric Blue default and valid hex colors", () => {
  const names = JARVIS_THEMES.map((t) => t.name);
  for (const required of [
    "Electric Blue",
    "Cyan",
    "Nebula",
    "Matrix",
    "Solar",
    "Iron Core",
    "Crimson",
    "Lunar Silver",
  ]) {
    assert.ok(names.includes(required), `Missing theme: ${required}`);
  }
  assert.equal(resolveTheme(null).name, "Electric Blue");
  assert.equal(resolveTheme("cyan").name, "Cyan");
  assert.equal(resolveTheme("Crimson").name, "Crimson");
  assert.equal(resolveTheme("lunar").name, "Lunar Silver");
  for (const theme of JARVIS_THEMES) {
    assert.match(theme.primary, /^#[0-9a-f]{6}$/i);
    assert.match(theme.secondary, /^#[0-9a-f]{6}$/i);
  }
});

test("global state machine derives deterministic priority states", () => {
  const base = {
    executingCount: 0,
    isSpeaking: false,
    isSearching: false,
    isThinking: false,
    isListening: false,
    isWakeReady: false,
    wakeWordEnabled: true,
    errorMessage: null,
  };
  assert.equal(deriveJarvisMachineState(base).state, "STANDBY");
  assert.equal(deriveJarvisMachineState({ ...base, isWakeReady: true }).state, "WAKE_READY");
  assert.equal(deriveJarvisMachineState({ ...base, isListening: true }).state, "LISTENING");
  assert.equal(deriveJarvisMachineState({ ...base, isThinking: true }).state, "THINKING");
  assert.equal(deriveJarvisMachineState({ ...base, isSearching: true }).state, "SEARCHING");
  assert.equal(deriveJarvisMachineState({ ...base, errorMessage: "Timeout" }).state, "ERROR");
  assert.equal(deriveJarvisMachineState({ ...base, isSpeaking: true, errorMessage: "Err" }).state, "SPEAKING");
  assert.equal(deriveJarvisMachineState({ ...base, executingCount: 1, isSpeaking: true }).state, "EXECUTING");
});

test("web intelligence blocks SSRF URLs and strips scripts from HTML", () => {
  for (const bad of [
    "http://example.com",
    "https://localhost/admin",
    "https://127.0.0.1:8080/",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.1/internal",
    "https://192.168.1.5/",
    "https://user:pass@example.com/",
    "javascript:alert(1)",
  ]) {
    assert.throws(() => validateSafePublicHttpsUrl(bad));
  }
  assert.equal(validateSafePublicHttpsUrl("https://example.com/docs").hostname, "example.com");

  const parsed = extractTextFromHtml(
    "<html><head><title>Test &amp; Title</title><script>evil()</script><style>body{}</style></head><body><h1>Hello</h1><p>World</p></body></html>"
  );
  assert.equal(parsed.title, "Test & Title");
  assert.ok(!parsed.text.includes("evil"));
  assert.match(parsed.text, /Hello/);
  assert.match(parsed.text, /World/);
});

test("calendar conflict detector and free slot recommender work accurately", () => {
  const events = [
    { id: "1", summary: "Standup", start: "2026-12-10T09:00:00Z", end: "2026-12-10T09:45:00Z" },
    { id: "2", summary: "Design Review", start: "2026-12-10T09:30:00Z", end: "2026-12-10T10:30:00Z" },
  ];
  const conflicts = findCalendarConflicts(events);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].first.id, "1");
  assert.equal(conflicts[0].second.id, "2");

  const slots = suggestAvailableSlots(events, 30, new Date("2026-12-10T08:40:00Z"));
  assert.ok(slots.length >= 1);
  for (const slot of slots) {
    const s = Date.parse(slot.startIso);
    const e = Date.parse(slot.endIso);
    assert.equal(e - s, 30 * 60_000);
  }
});

test("email validation prevents header injection and malformed recipients", () => {
  assert.throws(() => validateEmailDraft({ to: "invalid-email", subject: "Hi", body: "Test" }));
  assert.throws(() => validateEmailDraft({ to: "a@b.com", subject: "   ", body: "Test" }));
  assert.throws(() =>
    validateEmailDraft({ to: "boss@example.com\r\nBcc: evil@test.com", subject: "Ok", body: "Hi" })
  );
  const clean = validateEmailDraft({
    to: "boss@example.com",
    subject: "Hello\nInjected: true",
    body: "Body text",
  });
  assert.ok(!clean.subject.includes("\n"));
});

test("universal approval rejects explicit rejection and logs audit entries", async () => {
  let sent = 0;
  const h = harness({
    modules: {
      "./gmail": {
        sendGmailMessage: async () => {
          sent++;
          return { id: "msg-1" };
        },
        validateEmailDraft,
      },
    },
  });
  h.state.session.scopes.push("https://www.googleapis.com/auth/gmail.send");
  const actions = h.load("src/lib/actions.ts");
  const token = await actions.proposeAction({
    kind: "gmail-send",
    args: { to: "team@example.com", subject: "Update", body: "Hello team" },
  });
  assert.equal(sent, 0);
  const rejected = await actions.rejectProposal(token, "Not ready");
  assert.equal(rejected.status, "rejected");
  await assert.rejects(actions.executeApproved(token), /already submitted/);
  assert.equal(sent, 0);
  const log = await actions.listAuditLog("owner@test.invalid");
  assert.ok(log.some((e) => e.status === "rejected" && e.kind === "gmail-send"));
});

test("mission engine supports planning, pause, approval-wait and cancel", async () => {
  const h = harness({
    modules: {
      "./ai-provider": {
        generateJsonCompletion: async () => ({
          data: {
            steps: [
              { title: "Check memories", tool: "memory_search", input: "project" },
              { title: "Create reminder", tool: "propose_reminder", input: JSON.stringify({ title: "Review report", dueIso: "2030-01-01T10:00:00Z" }) },
              { title: "Final report", tool: "synthesize_report", input: "Report" },
            ],
          },
          provider: "gemini",
        }),
        generateCompletion: async () => ({ text: "Synthesized report.", provider: "gemini", sources: [] }),
      },
    },
  });
  const missions = h.load("src/lib/missions.ts");
  const created = await missions.createMission("owner@test.invalid", "Prepare a report about my project");
  assert.equal(created.status, "planned");
  assert.equal(created.steps.length, 3);

  const running = await missions.runMission("owner@test.invalid", created.id);
  assert.equal(running.status, "waiting_approval");
  assert.equal(running.steps[0].status, "done");
  assert.equal(running.steps[1].status, "waiting_approval");
  assert.ok(running.steps[1].approvalToken);

  const paused = await missions.controlMission("owner@test.invalid", created.id, "pause");
  assert.equal(paused.mission.status, "paused");

  const cancelled = await missions.controlMission("owner@test.invalid", created.id, "cancel");
  assert.equal(cancelled.mission.status, "cancelled");
});
