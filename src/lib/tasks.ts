import { readDocument, atomicDocument } from "./durable-store";
import { backgroundMemory } from "./memory-store";
import { getValidGoogleAccessToken, hasScope } from "./google-auth";
import { fetchTodayCalendarEvents, fetchYouTubeDashboard } from "./google-apis";
import { generateGroundedMorningBrief } from "./gemini";
export interface TaskState { reminders: Array<{ id: string; title: string; due: string; done: boolean }>; dailyBrief?: boolean; lastBriefDay?: string; brief?: { generatedAt: string; text: string }; error?: string }
export const emptyTasks = (): TaskState => ({ reminders: [] });
export function readTasks() { return readDocument("tasks", emptyTasks); }
export async function prepareDailyBrief() {
  const state = await readTasks(); const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  if (!state.dailyBrief || state.lastBriefDay === day) return { skipped: true };
  const claimed = await atomicDocument("brief-lock", () => ({ until: 0 }), (lock) => { if (lock.until > Date.now()) return false; lock.until = Date.now() + 300000; return true; });
  if (!claimed) return { skipped: true };
  try {
    const memory = await backgroundMemory(); const auth = await getValidGoogleAccessToken(true);
    const events = auth && (hasScope(auth.session, "https://www.googleapis.com/auth/calendar.readonly") || hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events")) ? await fetchTodayCalendarEvents(auth.accessToken, "Asia/Kolkata").catch(() => []) : [];
    const channel = auth && (hasScope(auth.session, "https://www.googleapis.com/auth/youtube.readonly") || hasScope(auth.session, "https://www.googleapis.com/auth/youtube.force-ssl")) ? (await fetchYouTubeDashboard(auth.accessToken).catch(() => ({ channel: null }))).channel : null;
    const brief = await generateGroundedMorningBrief({ watchlist: memory.watchlist, memories: memory.memories, events, channel, clientNowIso: new Date().toISOString(), timezone: "Asia/Kolkata" });
    await atomicDocument("tasks", emptyTasks, (current) => { current.lastBriefDay = day; current.brief = { generatedAt: new Date().toISOString(), text: `${brief.greeting}\n\n${brief.calendarSummary}\n\n${brief.youtubeSummary}\n\n${brief.marketBrief}` }; current.error = undefined; });
    return { prepared: true };
  } catch (err) { await atomicDocument("tasks", emptyTasks, (current) => { current.error = err instanceof Error ? err.message.slice(0, 300) : "Daily preparation failed."; }); throw err; }
  finally { await atomicDocument("brief-lock", () => ({ until: 0 }), (lock) => { lock.until = 0; }); }
}
