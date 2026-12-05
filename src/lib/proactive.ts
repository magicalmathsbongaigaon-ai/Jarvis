import { fetchTodayCalendarEvents, fetchUpcomingCalendarEvents, findCalendarConflicts } from "./google-apis";
import { triageInbox } from "./gmail";
import { getValidGoogleAccessToken, hasScope } from "./google-auth";
import { getAllMemories, getUserPreferences } from "./memory-store";
import { readTasks } from "./tasks";
import type { ProactiveAlert } from "./types";

export async function collectProactiveDigest(
  email: string,
  timezone = "Asia/Kolkata"
): Promise<{
  alerts: ProactiveAlert[];
  settings: Awaited<ReturnType<typeof getUserPreferences>>["proactive"];
  checkedAt: string;
}> {
  const [prefs, tasks, memories, auth] = await Promise.all([
    getUserPreferences().catch(() => null),
    readTasks(email).catch(() => ({ reminders: [], dailyBrief: false, brief: undefined })),
    getAllMemories().catch(() => []),
    getValidGoogleAccessToken(),
  ]);

  const settings = prefs?.proactive || {
    morningBriefEnabled: true,
    calendarRemindersEnabled: true,
    emailAlertsEnabled: true,
    taskFollowUpsEnabled: true,
    projectUpdatesEnabled: true,
  };

  const alerts: ProactiveAlert[] = [];
  const now = Date.now();

  if (settings.taskFollowUpsEnabled) {
    const dueReminders = (tasks.reminders || []).filter(
      (r) => !r.done && Date.parse(r.due) <= now + 3_600_000
    );
    for (const r of dueReminders.slice(0, 4)) {
      const overdue = Date.parse(r.due) <= now;
      alerts.push({
        id: `rem-${r.id}`,
        category: "task",
        severity: overdue ? "attention" : "info",
        title: overdue ? `Reminder due: ${r.title}` : `Upcoming reminder: ${r.title}`,
        detail: `Scheduled for ${new Date(r.due).toLocaleString()}`,
        timestamp: r.due,
        actionHref: "/tasks",
      });
    }
  }

  if (settings.morningBriefEnabled && tasks.brief) {
    alerts.push({
      id: `brief-${tasks.brief.generatedAt}`,
      category: "brief",
      severity: "info",
      title: "Daily Morning Brief ready",
      detail: tasks.brief.text.slice(0, 160),
      timestamp: tasks.brief.generatedAt,
      actionHref: "/tasks",
    });
  }

  if (settings.projectUpdatesEnabled) {
    const activeProjects = memories.filter((m) => m.category === "project").slice(0, 3);
    for (const proj of activeProjects) {
      alerts.push({
        id: `proj-${proj.id}`,
        category: "project",
        severity: "info",
        title: "Active project tracked",
        detail: proj.content.slice(0, 140),
        timestamp: proj.updatedAt,
        actionHref: "/memory",
      });
    }
  }

  if (auth) {
    if (
      settings.calendarRemindersEnabled &&
      (hasScope(auth.session, "https://www.googleapis.com/auth/calendar.readonly") ||
        hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events"))
    ) {
      try {
        const [today, upcoming] = await Promise.all([
          fetchTodayCalendarEvents(auth.accessToken, timezone),
          fetchUpcomingCalendarEvents(auth.accessToken, timezone, 7),
        ]);
        const soon = today.filter((e) => {
          const t = Date.parse(e.start);
          return !e.allDay && t >= now && t <= now + 3 * 3_600_000;
        });
        for (const evt of soon.slice(0, 3)) {
          alerts.push({
            id: `cal-${evt.id}`,
            category: "calendar",
            severity: "attention",
            title: `Upcoming meeting: ${evt.summary}`,
            detail: `Starts at ${new Date(evt.start).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}`,
            timestamp: evt.start,
            actionHref: "/workspace",
          });
        }
        const conflicts = findCalendarConflicts(upcoming);
        if (conflicts.length > 0) {
          alerts.push({
            id: `conflict-${conflicts[0].first.id}`,
            category: "calendar",
            severity: "attention",
            title: `${conflicts.length} calendar conflict(s) this week`,
            detail: `"${conflicts[0].first.summary}" overlaps with "${conflicts[0].second.summary}"`,
            timestamp: conflicts[0].first.start,
            actionHref: "/workspace",
          });
        }
      } catch {
        // Non-fatal
      }
    }

    if (
      settings.emailAlertsEnabled &&
      hasScope(auth.session, "https://www.googleapis.com/auth/gmail.readonly")
    ) {
      try {
        const triage = await triageInbox(auth.accessToken, auth.session.email);
        const attention = triage.filter((m) => m.likelyUnanswered || m.important);
        if (attention.length > 0) {
          alerts.push({
            id: `mail-${attention[0].id}`,
            category: "email",
            severity: "attention",
            title: `${attention.length} inbox message(s) may need attention`,
            detail: `Latest: "${attention[0].subject}" from ${attention[0].from}`,
            timestamp: new Date().toISOString(),
            actionHref: "/workspace",
          });
        }
      } catch {
        // Non-fatal
      }
    }
  }

  return {
    alerts,
    settings,
    checkedAt: new Date().toISOString(),
  };
}
