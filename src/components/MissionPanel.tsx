"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  Rocket,
  Trash2,
  XCircle,
} from "lucide-react";
import { ActionApproval } from "@/components/ActionApproval";
import { useJarvisState } from "@/components/JarvisStateProvider";
import type { MissionRecord } from "@/lib/types";

export function MissionPanel({
  ownerAllowed,
  initialGoal = "",
}: {
  ownerAllowed?: boolean;
  initialGoal?: string;
}) {
  const { beginExecution, endExecution, setBrainState } = useJarvisState();
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [goal, setGoal] = useState(initialGoal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadMissions = useCallback(async () => {
    if (!ownerAllowed) return;
    try {
      const res = await fetch("/api/missions", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { missions?: MissionRecord[] };
      setMissions(data.missions || []);
    } catch {}
  }, [ownerAllowed]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadMissions();
    }, 0);
    return () => clearTimeout(t);
  }, [loadMissions]);

  const launchMission = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = goal.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError("");
    beginExecution("mission-run", `Running mission: ${clean.slice(0, 60)}`);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: clean, timezone: tz }),
      });
      const data = (await res.json()) as { mission?: MissionRecord; error?: string };
      if (!res.ok) throw new Error(data.error || "Mission launch failed.");
      setGoal("");
      await loadMissions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Mission failed.";
      setError(msg);
      setBrainState({ errorMessage: msg });
    } finally {
      endExecution("mission-run");
      setBusy(false);
    }
  };

  const control = async (
    id: string,
    action: "pause" | "resume" | "cancel" | "approve_step" | "delete"
  ) => {
    if (busy) return;
    setBusy(true);
    setError("");
    if (action === "resume" || action === "approve_step") {
      beginExecution(`mission-${id}`, "Executing mission step.");
    }
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/missions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, timezone: tz }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Mission update failed.");
      await loadMissions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mission update failed.");
    } finally {
      endExecution(`mission-${id}`);
      setBusy(false);
    }
  };

  if (!ownerAllowed) {
    return (
      <section className="rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-5">
        <h2 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.16em] text-cyan-200">
          <Rocket className="h-4 w-4 text-cyan-400" />
          <span>Mission Execution Engine</span>
        </h2>
        <p className="mt-2 text-xs text-sky-300">
          Sign in with Google in Workspace to plan, pause, resume, and run multi-step missions using your private tools and approvals.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.16em] text-cyan-200">
            <Rocket className="h-4 w-4 text-cyan-400" />
            <span>Mission Execution Engine</span>
          </h2>
          <p className="mt-1 text-xs text-sky-300/85">
            Decomposes goals into tool steps, pauses for approvals on consequential actions, and produces verified reports.
          </p>
        </div>
        <span className="rounded-full border border-cyan-400/35 bg-sky-500/10 px-2.5 py-1 font-mono text-[10px] text-cyan-200">
          {missions.length} mission(s)
        </span>
      </div>

      <form onSubmit={launchMission} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          maxLength={2000}
          placeholder='e.g. "Prepare a report about my project and check calendar conflicts"'
          aria-label="Mission goal"
          className="min-w-0 flex-1 rounded-xl border border-sky-500/30 bg-[var(--surface-base)] px-3.5 py-2 text-xs text-sky-50 placeholder:text-sky-400/50 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !goal.trim()}
          className="hud-control justify-center border-cyan-400/50 bg-sky-500/20 font-semibold disabled:opacity-40"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Rocket className="h-3.5 w-3.5" />
          )}
          <span>{busy ? "Running…" : "Launch Mission"}</span>
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-xl border border-amber-400/40 p-2.5 text-xs text-amber-200">
          {error}
        </p>
      )}

      {missions.length === 0 ? (
        <p className="text-xs text-sky-300/80">
          No active or past missions yet. Launch a mission above to break down and execute multi-step work.
        </p>
      ) : (
        <div className="space-y-3">
          {missions.slice(0, 5).map((m) => {
            const doneCount = m.steps.filter((s) => s.status === "done").length;
            return (
              <article
                key={m.id}
                className="space-y-3 rounded-xl border border-sky-500/25 bg-[var(--surface-base)]/90 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium text-cyan-100">{m.goal}</h3>
                    <p className="mt-0.5 font-mono text-[10px] uppercase text-sky-400">
                      Status: {m.status} · {doneCount}/{m.steps.length} steps ·{" "}
                      {new Date(m.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(m.status === "paused" || m.status === "failed" || m.status === "planned") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void control(m.id, "resume")}
                        className="hud-control text-[11px]"
                      >
                        <Play className="h-3 w-3" />
                        <span>Resume</span>
                      </button>
                    )}
                    {m.status === "running" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void control(m.id, "pause")}
                        className="hud-control text-[11px]"
                      >
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </button>
                    )}
                    {m.status !== "completed" && m.status !== "cancelled" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void control(m.id, "cancel")}
                        className="hud-control text-[11px]"
                      >
                        <XCircle className="h-3 w-3" />
                        <span>Cancel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void control(m.id, "delete")}
                      aria-label="Delete mission"
                      className="hud-control text-[11px]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <ol className="space-y-1.5">
                  {m.steps.map((step, idx) => (
                    <li
                      key={step.id}
                      className="rounded-lg border border-sky-500/15 bg-[var(--surface-panel)]/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sky-100">
                          {idx + 1}. {step.title}{" "}
                          <span className="font-mono text-[10px] text-sky-400">
                            [{step.tool}]
                          </span>
                        </span>
                        <span className="font-mono text-[10px] uppercase text-cyan-300">
                          {step.status}
                        </span>
                      </div>
                      {step.error && (
                        <p className="mt-1 text-[11px] text-amber-200">{step.error}</p>
                      )}
                      {step.status === "waiting_approval" && step.approvalToken && (
                        <ActionApproval
                          token={step.approvalToken}
                          label={step.title}
                          onComplete={() => void control(m.id, "approve_step")}
                          onCancel={() => void control(m.id, "cancel")}
                        />
                      )}
                    </li>
                  ))}
                </ol>

                {m.error && (
                  <p className="text-xs text-amber-200">{m.error}</p>
                )}

                {m.finalResult && (
                  <details className="rounded-xl border border-cyan-400/30 bg-sky-500/10 p-3">
                    <summary className="flex cursor-pointer items-center gap-1.5 font-mono text-xs text-cyan-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Mission Result</span>
                    </summary>
                    <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-sky-100">
                      {m.finalResult}
                    </p>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
