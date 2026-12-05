import crypto from "node:crypto";
import { atomicDocument, readDocument } from "./durable-store";
import { generateCompletion, generateJsonCompletion } from "./ai-provider";
import { proposeAction, recordAuditEvent } from "./actions";
import {
  fetchUpcomingCalendarEvents,
  fetchYouTubeDashboard,
  findCalendarConflicts,
} from "./google-apis";
import { triageInbox } from "./gmail";
import { getValidGoogleAccessToken, hasScope } from "./google-auth";
import { getAllMemories, recordEpisodicMemory } from "./memory-store";
import { runWebResearch } from "./web-intel";
import type { MissionRecord, MissionStep, MissionStepTool } from "./types";

const initial = () => ({ missions: [] as MissionRecord[] });

const ALLOWED_TOOLS = new Set<MissionStepTool>([
  "memory_search",
  "calendar_read",
  "gmail_triage",
  "youtube_stats",
  "web_research",
  "synthesize_report",
  "propose_calendar",
  "propose_reminder",
  "propose_email",
]);

export async function listMissions(email: string): Promise<MissionRecord[]> {
  const doc = await readDocument("missions", initial, email);
  return doc.missions;
}

export async function createMission(
  email: string,
  goal: string,
  timezone = "Asia/Kolkata"
): Promise<MissionRecord> {
  const cleanGoal = goal.trim().slice(0, 2000);
  if (!cleanGoal) throw new Error("Provide a mission goal.");

  let plannedSteps: Array<{ title: string; tool: MissionStepTool; input: string }> = [];
  try {
    const { data } = await generateJsonCompletion<{
      steps?: Array<{ title?: string; tool?: string; input?: string }>;
    }>({
      temperature: 0.2,
      systemInstruction: `You are J.A.R.V.I.S. Mission Planner. Decompose Boss's goal into 2 to 5 concrete, ordered steps using ONLY these tools:
- memory_search: search Boss's saved facts/projects/preferences
- calendar_read: inspect upcoming Google Calendar events & conflicts
- gmail_triage: scan inbox for important or unanswered emails
- youtube_stats: inspect Boss's YouTube channel performance
- web_research: research public web information for a query
- propose_reminder: prepare an approval-gated reminder (input JSON {"title":string,"dueIso":string})
- propose_calendar: prepare an approval-gated calendar event (input JSON {"title":string,"startIso":string,"endIso":string})
- synthesize_report: combine prior tool outputs into a final executive brief/report (always include as the final step when producing a report)

Timezone: ${timezone}. Current time: ${new Date().toISOString()}.
Return JSON: { "steps": [{ "title": string, "tool": string, "input": string }] }.`,
      messages: [{ role: "user", content: cleanGoal }],
    });

    plannedSteps = (data.steps || [])
      .filter(
        (s): s is { title: string; tool: MissionStepTool; input: string } =>
          Boolean(
            s &&
              typeof s.title === "string" &&
              s.title.trim() &&
              typeof s.tool === "string" &&
              ALLOWED_TOOLS.has(s.tool as MissionStepTool)
          )
      )
      .slice(0, 6)
      .map((s) => ({
        title: s.title.trim().slice(0, 120),
        tool: s.tool as MissionStepTool,
        input: (typeof s.input === "string" ? s.input : cleanGoal).slice(0, 1000),
      }));
  } catch {
    // Fallback deterministic mission plan
  }

  if (plannedSteps.length === 0) {
    plannedSteps = [
      { title: "Retrieve relevant personal & project memories", tool: "memory_search", input: cleanGoal },
      { title: "Gather web research & context", tool: "web_research", input: cleanGoal },
      { title: "Synthesize final mission report", tool: "synthesize_report", input: cleanGoal },
    ];
  }

  if (!plannedSteps.some((s) => s.tool === "synthesize_report")) {
    plannedSteps.push({
      title: "Synthesize final mission deliverable",
      tool: "synthesize_report",
      input: cleanGoal,
    });
  }

  const now = new Date().toISOString();
  const mission: MissionRecord = {
    id: crypto.randomUUID(),
    goal: cleanGoal,
    status: "planned",
    steps: plannedSteps.map((s) => ({
      id: crypto.randomUUID(),
      title: s.title,
      tool: s.tool,
      input: s.input,
      status: "pending",
    })),
    createdAt: now,
    updatedAt: now,
    timeoutMs: 85_000,
    maxSteps: 8,
  };

  await atomicDocument(
    "missions",
    initial,
    (state) => {
      state.missions.unshift(mission);
      state.missions = state.missions.slice(0, 25);
    },
    email
  );

  await recordAuditEvent(email, {
    kind: "mission",
    status: "proposed",
    summary: `Planned mission "${cleanGoal.slice(0, 80)}" (${mission.steps.length} steps)`,
  });

  return mission;
}

async function executeSingleStep(
  mission: MissionRecord,
  step: MissionStep,
  timezone: string
): Promise<{
  output?: string;
  sources?: Array<{ title: string; uri: string }>;
  approvalToken?: string;
}> {
  if (step.tool === "memory_search") {
    const memories = await getAllMemories().catch(() => []);
    const terms = step.input
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2);
    const hits = memories
      .filter(
        (m) =>
          terms.length === 0 ||
          terms.some((t) => m.content.toLowerCase().includes(t)) ||
          m.category === "project" ||
          m.category === "goal"
      )
      .slice(0, 10);
    return {
      output: hits.length
        ? hits.map((m) => `- [${m.category}] ${m.content}`).join("\n")
        : "No matching saved memories found.",
    };
  }

  if (step.tool === "calendar_read") {
    const auth = await getValidGoogleAccessToken();
    if (
      !auth ||
      (!hasScope(auth.session, "https://www.googleapis.com/auth/calendar.readonly") &&
        !hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events"))
    ) {
      return { output: "Google Calendar is not connected or lacks read scope." };
    }
    const events = await fetchUpcomingCalendarEvents(auth.accessToken, timezone, 7);
    const conflicts = findCalendarConflicts(events);
    return {
      output: JSON.stringify({
        eventCount: events.length,
        events: events.slice(0, 12),
        conflictCount: conflicts.length,
      }),
    };
  }

  if (step.tool === "gmail_triage") {
    const auth = await getValidGoogleAccessToken();
    if (!auth || !hasScope(auth.session, "https://www.googleapis.com/auth/gmail.readonly")) {
      return { output: "Gmail read-only access is not connected." };
    }
    const triage = await triageInbox(auth.accessToken, auth.session.email);
    return { output: JSON.stringify(triage.slice(0, 8)) };
  }

  if (step.tool === "youtube_stats") {
    const auth = await getValidGoogleAccessToken();
    if (
      !auth ||
      (!hasScope(auth.session, "https://www.googleapis.com/auth/youtube.readonly") &&
        !hasScope(auth.session, "https://www.googleapis.com/auth/youtube.force-ssl"))
    ) {
      return { output: "YouTube is not connected." };
    }
    const yt = await fetchYouTubeDashboard(auth.accessToken);
    return { output: JSON.stringify({ channel: yt.channel, videos: yt.videos.slice(0, 4) }) };
  }

  if (step.tool === "web_research") {
    const res = await runWebResearch({
      query: step.input || mission.goal,
      clientNowIso: new Date().toISOString(),
    });
    return { output: res.summary, sources: res.sources };
  }

  if (step.tool === "propose_reminder") {
    let parsed: { title?: string; dueIso?: string } = {};
    try {
      parsed = JSON.parse(step.input);
    } catch {
      parsed = {
        title: step.title,
        dueIso: new Date(Date.now() + 3600_000).toISOString(),
      };
    }
    const title = (parsed.title || step.title).slice(0, 300);
    const due =
      parsed.dueIso && Date.parse(parsed.dueIso) > Date.now()
        ? new Date(parsed.dueIso).toISOString()
        : new Date(Date.now() + 3600_000).toISOString();
    const approvalToken = await proposeAction({
      kind: "reminder",
      args: { title, due },
    });
    return {
      approvalToken,
      output: `Waiting for Boss approval to create reminder "${title}" at ${due}.`,
    };
  }

  if (step.tool === "propose_calendar") {
    let parsed: { title?: string; startIso?: string; endIso?: string } = {};
    try {
      parsed = JSON.parse(step.input);
    } catch {
      const start = Date.now() + 24 * 3600_000;
      parsed = {
        title: step.title,
        startIso: new Date(start).toISOString(),
        endIso: new Date(start + 30 * 60_000).toISOString(),
      };
    }
    const approvalToken = await proposeAction({
      kind: "calendar",
      args: {
        title: (parsed.title || step.title).slice(0, 300),
        startIso: parsed.startIso || new Date(Date.now() + 24 * 3600_000).toISOString(),
        endIso: parsed.endIso || new Date(Date.now() + 24.5 * 3600_000).toISOString(),
        timeZone: timezone,
      },
    });
    return {
      approvalToken,
      output: `Waiting for Boss approval to schedule "${parsed.title || step.title}".`,
    };
  }

  // synthesize_report
  const priorContext = mission.steps
    .filter((s) => s.status === "done" && s.output)
    .map((s) => `## ${s.title} (${s.tool})\n${s.output}`)
    .join("\n\n");

  const synthesis = await generateCompletion({
    temperature: 0.3,
    systemInstruction:
      "You are J.A.R.V.I.S. Produce a structured, accurate executive report based strictly on the collected step outputs. Clearly note any disconnected integrations or missing data instead of inventing details.",
    messages: [
      {
        role: "user",
        content: `Mission Goal: ${mission.goal}\n\nCollected Evidence:\n${priorContext || "No prior evidence collected."}`,
      },
    ],
  });
  return { output: synthesis.text };
}

export async function runMission(
  email: string,
  missionId: string,
  timezone = "Asia/Kolkata"
): Promise<MissionRecord> {
  const startedAt = Date.now();
  let current = (await listMissions(email)).find((m) => m.id === missionId);
  if (!current) throw new Error("Mission not found.");
  if (current.status === "cancelled") {
    throw new Error("This mission was cancelled.");
  }

  const updateMission = async (mutator: (m: MissionRecord) => void) => {
    return atomicDocument(
      "missions",
      initial,
      (state) => {
        const idx = state.missions.findIndex((m) => m.id === missionId);
        if (idx === -1) throw new Error("Mission not found.");
        mutator(state.missions[idx]);
        state.missions[idx].updatedAt = new Date().toISOString();
        return state.missions[idx];
      },
      email
    );
  };

  current = await updateMission((m) => {
    m.status = "running";
    m.error = undefined;
  });

  let executed = 0;
  for (let i = 0; i < current.steps.length; i++) {
    const latest = (await listMissions(email)).find((m) => m.id === missionId);
    if (!latest || latest.status === "paused" || latest.status === "cancelled") {
      return latest || current;
    }

    const step = latest.steps[i];
    if (step.status === "done" || step.status === "skipped") continue;

    if (executed >= latest.maxSteps || Date.now() - startedAt > latest.timeoutMs) {
      return await updateMission((m) => {
        m.status = "paused";
        m.error = "Execution limit or timeout reached; resume to continue.";
      });
    }

    await updateMission((m) => {
      m.steps[i].status = "running";
      m.steps[i].startedAt = new Date().toISOString();
      m.steps[i].error = undefined;
    });

    try {
      const res = await executeSingleStep(latest, step, timezone);
      executed++;

      if (res.approvalToken) {
        return await updateMission((m) => {
          m.status = "waiting_approval";
          m.steps[i].status = "waiting_approval";
          m.steps[i].approvalToken = res.approvalToken;
          m.steps[i].output = res.output;
        });
      }

      current = await updateMission((m) => {
        m.steps[i].status = "done";
        m.steps[i].output = res.output;
        m.steps[i].completedAt = new Date().toISOString();
        if (res.sources?.length) {
          m.sources = [...(m.sources || []), ...res.sources].filter(
            (s, idx, arr) => arr.findIndex((o) => o.uri === s.uri) === idx
          );
        }
        if (step.tool === "synthesize_report" && res.output) {
          m.finalResult = res.output;
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Step execution failed.";
      await recordAuditEvent(email, {
        kind: "mission",
        status: "failed",
        summary: `Mission failed at "${step.title}"`,
        detail: msg,
      });
      return await updateMission((m) => {
        m.status = "failed";
        m.error = msg;
        m.steps[i].status = "failed";
        m.steps[i].error = msg;
      });
    }
  }

  const finalMission = await updateMission((m) => {
    m.status = "completed";
    if (!m.finalResult) {
      m.finalResult = m.steps
        .filter((s) => s.output)
        .map((s) => `${s.title}: ${s.output}`)
        .join("\n\n");
    }
  });

  await recordAuditEvent(email, {
    kind: "mission",
    status: "done",
    summary: `Completed mission "${finalMission.goal.slice(0, 80)}"`,
  });
  void recordEpisodicMemory(
    `Mission completed: ${finalMission.goal.slice(0, 160)}`,
    4
  );

  return finalMission;
}

export async function controlMission(
  email: string,
  missionId: string,
  action: "pause" | "resume" | "cancel" | "approve_step" | "delete",
  timezone = "Asia/Kolkata"
) {
  if (action === "delete") {
    await atomicDocument(
      "missions",
      initial,
      (state) => {
        state.missions = state.missions.filter((m) => m.id !== missionId);
      },
      email
    );
    return { deleted: true };
  }

  if (action === "pause" || action === "cancel") {
    const updated = await atomicDocument(
      "missions",
      initial,
      (state) => {
        const m = state.missions.find((item) => item.id === missionId);
        if (!m) throw new Error("Mission not found.");
        m.status = action === "pause" ? "paused" : "cancelled";
        m.updatedAt = new Date().toISOString();
        return m;
      },
      email
    );
    await recordAuditEvent(email, {
      kind: "mission",
      status: action === "cancel" ? "cancelled" : "proposed",
      summary: `${action === "pause" ? "Paused" : "Cancelled"} mission "${updated.goal.slice(0, 60)}"`,
    });
    return { mission: updated };
  }

  if (action === "approve_step") {
    await atomicDocument(
      "missions",
      initial,
      (state) => {
        const m = state.missions.find((item) => item.id === missionId);
        if (!m) throw new Error("Mission not found.");
        const waiting = m.steps.find((s) => s.status === "waiting_approval");
        if (waiting) {
          waiting.status = "done";
          waiting.approvalToken = undefined;
          waiting.completedAt = new Date().toISOString();
        }
        m.status = "running";
      },
      email
    );
  }

  const mission = await runMission(email, missionId, timezone);
  return { mission };
}
