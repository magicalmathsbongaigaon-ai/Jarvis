"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Bell,
  Brain,
  Calendar,
  Cpu,
  Mail,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { MissionPanel } from "@/components/MissionPanel";
import { useJarvisState } from "@/components/JarvisStateProvider";
import type {
  AppStatusResponse,
  AuditLogEntry,
  CalendarEventItem,
  MemoryItem,
  ProactiveAlert,
  UserPreferences,
} from "@/lib/types";

export function CommandCentreWidgets({
  status,
  memories,
  onQuickPrompt,
}: {
  status: AppStatusResponse | null;
  memories: MemoryItem[];
  onQuickPrompt: (prompt: string) => void;
}) {
  const { snapshot, history } = useJarvisState();
  const [alerts, setAlerts] = useState<ProactiveAlert[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEventItem[]>([]);
  const [unansweredMail, setUnansweredMail] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadTelemetry = useCallback(async () => {
    if (!status?.ownerAllowed) return;
    setRefreshing(true);
    const tz =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
    try {
      const [proactiveRes, auditRes, prefsRes] = await Promise.all([
        fetch(`/api/proactive?tz=${encodeURIComponent(tz)}`, { cache: "no-store" }),
        fetch("/api/actions", { cache: "no-store" }),
        fetch("/api/preferences", { cache: "no-store" }),
      ]);
      if (proactiveRes.ok) {
        const d = (await proactiveRes.json()) as { alerts?: ProactiveAlert[] };
        setAlerts(d.alerts || []);
      }
      if (auditRes.ok) {
        const d = (await auditRes.json()) as { entries?: AuditLogEntry[] };
        setAuditEntries(d.entries || []);
      }
      if (prefsRes.ok) {
        const d = (await prefsRes.json()) as { preferences?: UserPreferences };
        if (d.preferences) setPrefs(d.preferences);
      }

      if (status.google.connected && status.google.hasCalendarRead) {
        const calRes = await fetch(
          `/api/google/calendar?tz=${encodeURIComponent(tz)}&days=7`,
          { cache: "no-store" }
        );
        if (calRes.ok) {
          const d = (await calRes.json()) as { events?: CalendarEventItem[] };
          setUpcomingEvents(d.events || []);
        }
      }
      if (status.google.connected && status.hasGmailRead) {
        const mailRes = await fetch("/api/google/gmail?mode=triage", {
          cache: "no-store",
        });
        if (mailRes.ok) {
          const d = (await mailRes.json()) as { unansweredCount?: number };
          if (typeof d.unansweredCount === "number") {
            setUnansweredMail(d.unansweredCount);
          }
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [status]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadTelemetry();
    }, 0);
    return () => clearTimeout(t);
  }, [loadTelemetry]);

  const updateProviderPref = async (provider: "auto" | "gemini" | "openai") => {
    if (!prefs) return;
    const next = { ...prefs, preferredProvider: provider };
    setPrefs(next);
    await fetch("/api/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferredProvider: provider }),
    }).catch(() => {});
  };

  const toggleProactive = async (
    key: keyof UserPreferences["proactive"],
    value: boolean
  ) => {
    if (!prefs) return;
    const nextProactive = { ...prefs.proactive, [key]: value };
    setPrefs({ ...prefs, proactive: nextProactive });
    await fetch("/api/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proactive: { [key]: value } }),
    }).catch(() => {});
  };

  const memoryCategories = memories.reduce<Record<string, number>>((acc, m) => {
    acc[m.category] = (acc[m.category] || 0) + 1;
    return acc;
  }, {});

  return (
    <section className="mt-6 space-y-5" aria-label="Command Centre Telemetry">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-cyan-200">
          Command Centre · Live System Telemetry
        </h2>
        {status?.ownerAllowed && (
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadTelemetry()}
            className="hud-control text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Refreshing…" : "Refresh telemetry"}</span>
          </button>
        )}
      </div>

      {/* Row 1: Real Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <div className="flex items-center justify-between text-cyan-300">
            <span className="font-mono text-[10px] uppercase tracking-wider">
              AI Brain &amp; State
            </span>
            <Cpu className="h-4 w-4" />
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-cyan-100">
            {snapshot.state}
          </p>
          <p className="mt-1 text-xs text-sky-300/85">
            Provider:{" "}
            {status?.aiProviders?.active && status.aiProviders.active !== "none"
              ? `${status.aiProviders.active.toUpperCase()} (${status.aiProviders.model})`
              : "Not configured"}
          </p>
        </article>

        <article className="rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <div className="flex items-center justify-between text-cyan-300">
            <span className="font-mono text-[10px] uppercase tracking-wider">
              Calendar Overview
            </span>
            <Calendar className="h-4 w-4" />
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-cyan-100">
            {status?.google.hasCalendarRead
              ? `${upcomingEvents.length} upcoming (7d)`
              : "Not connected"}
          </p>
          <p className="mt-1 truncate text-xs text-sky-300/85">
            {upcomingEvents[0]
              ? `Next: ${upcomingEvents[0].summary}`
              : status?.google.hasCalendarRead
                ? "No upcoming events found."
                : "Link Calendar in Workspace."}
          </p>
        </article>

        <article className="rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <div className="flex items-center justify-between text-cyan-300">
            <span className="font-mono text-[10px] uppercase tracking-wider">
              Email Overview
            </span>
            <Mail className="h-4 w-4" />
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-cyan-100">
            {status?.hasGmailRead
              ? unansweredMail !== null
                ? `${unansweredMail} needing attention`
                : "Connected"
              : "Not connected"}
          </p>
          <p className="mt-1 text-xs text-sky-300/85">
            {status?.hasGmailSend
              ? "Read + approval-gated send active"
              : status?.hasGmailRead
                ? "Read-only scope active"
                : "Grant Gmail access in Workspace"}
          </p>
        </article>

        <article className="rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <div className="flex items-center justify-between text-cyan-300">
            <span className="font-mono text-[10px] uppercase tracking-wider">
              Memory Status
            </span>
            <Brain className="h-4 w-4" />
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-cyan-100">
            {memories.length} active records
          </p>
          <p className="mt-1 truncate text-xs text-sky-300/85">
            {Object.entries(memoryCategories)
              .slice(0, 3)
              .map(([k, v]) => `${k}:${v}`)
              .join(" · ") || "No saved facts yet"}
          </p>
        </article>
      </div>

      {/* Quick Commands */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-sky-500/20 bg-[var(--surface-panel)]/80 p-3.5">
        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-cyan-300">
          Quick Commands:
        </span>
        {[
          "Check my calendar availability this week",
          "Triage my unanswered emails",
          "Summarize my active projects and goals",
          "Search latest AI engineering news",
        ].map((cmd) => (
          <button
            key={cmd}
            type="button"
            onClick={() => onQuickPrompt(cmd)}
            className="hud-control text-[11px]"
          >
            {cmd}
          </button>
        ))}
      </div>

      {/* Mission Execution Engine */}
      <MissionPanel ownerAllowed={status?.ownerAllowed} />

      {/* Row 2: Proactive Intelligence + Recent Activity + Connected Services & Settings */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Proactive Intelligence */}
        <section className="space-y-3 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-cyan-200">
              <Bell className="h-4 w-4 text-cyan-400" />
              <span>Proactive Intelligence</span>
            </h3>
            <Link href="/tasks" className="text-[11px] text-cyan-300 underline">
              Tasks
            </Link>
          </div>
          {!status?.ownerAllowed ? (
            <p className="text-xs text-sky-300">
              Sign in to view calendar alerts, due reminders, and inbox notifications.
            </p>
          ) : alerts.length === 0 ? (
            <p className="text-xs text-sky-300/85">
              All clear, Boss. No urgent calendar conflicts, due reminders, or unread alerts right now.
            </p>
          ) : (
            <ul className="space-y-2">
              {alerts.slice(0, 5).map((alert) => (
                <li
                  key={alert.id}
                  className="rounded-xl border border-sky-500/20 bg-[var(--surface-base)]/80 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-cyan-100">{alert.title}</span>
                    <span className="font-mono text-[9px] uppercase text-sky-400">
                      {alert.category}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-sky-300/85">{alert.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Activity & Audit History */}
        <section className="space-y-3 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-cyan-200">
              <Activity className="h-4 w-4 text-cyan-400" />
              <span>Recent Activity &amp; Audit</span>
            </h3>
            <span className="font-mono text-[10px] text-sky-400">
              {auditEntries.length} logged
            </span>
          </div>
          {auditEntries.length > 0 ? (
            <ul className="space-y-2">
              {auditEntries.slice(0, 5).map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-xl border border-sky-500/20 bg-[var(--surface-base)]/80 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sky-100">{entry.summary}</span>
                    <span className="font-mono text-[9px] uppercase text-cyan-300">
                      {entry.status}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-sky-400">
                    {entry.kind} · {new Date(entry.timestamp).toLocaleTimeString()}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-1.5">
              {history.slice(0, 5).map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-sky-500/15 bg-[var(--surface-base)]/75 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="font-mono text-cyan-300">{item.state}</span> ·{" "}
                  <span className="text-sky-200">{item.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Connected Services & Brain Settings */}
        <section className="space-y-3 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4">
          <h3 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-cyan-200">
            <Settings className="h-4 w-4 text-cyan-400" />
            <span>Connected Services &amp; Settings</span>
          </h3>
          <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-200">
              Gemini: {status?.hasGeminiKey ? "ON" : "MISSING"}
            </span>
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-200">
              OpenAI-Compat: {status?.hasOpenAIKey ? "ON" : "OFF"}
            </span>
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-200">
              Cloud Store: {status?.hasServerMemoryStore ? "ON" : "LOCAL"}
            </span>
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-200">
              ElevenLabs: {status?.hasElevenLabs ? "ON" : "DEVICE"}
            </span>
          </div>

          {prefs && (
            <div className="space-y-2 border-t border-sky-500/20 pt-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 text-sky-200">
                <span>Preferred AI Provider</span>
                <select
                  value={prefs.preferredProvider}
                  onChange={(e) =>
                    void updateProviderPref(
                      e.target.value as "auto" | "gemini" | "openai"
                    )
                  }
                  className="rounded-lg border border-sky-500/30 bg-[var(--surface-base)] px-2 py-1 text-xs text-cyan-100"
                >
                  <option value="auto">Auto</option>
                  <option value="gemini">Gemini</option>
                  <option value="openai">OpenAI-compatible</option>
                </select>
              </label>

              {(
                [
                  ["calendarRemindersEnabled", "Calendar alerts"],
                  ["emailAlertsEnabled", "Email triage alerts"],
                  ["taskFollowUpsEnabled", "Task follow-ups"],
                  ["projectUpdatesEnabled", "Project check-ins"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sky-200">
                  <input
                    type="checkbox"
                    checked={prefs.proactive[key]}
                    onChange={(e) => void toggleProactive(key, e.target.checked)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Link href="/workspace" className="hud-control text-[11px]">
              <ShieldCheck className="h-3 w-3" />
              <span>Workspace &amp; OAuth</span>
            </Link>
            <Link href="/memory" className="hud-control text-[11px]">
              <Brain className="h-3 w-3" />
              <span>Manage Memory</span>
            </Link>
          </div>
        </section>
      </div>
    </section>
  );
}
