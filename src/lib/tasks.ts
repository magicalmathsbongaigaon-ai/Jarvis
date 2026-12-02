import { readDocument, atomicDocument } from "./durable-store";
import { backgroundMemory } from "./memory-store";
import { getValidGoogleAccessToken, hasScope } from "./google-auth";
import { fetchTodayCalendarEvents, fetchYouTubeDashboard } from "./google-apis";
import { generateGroundedMorningBrief } from "./gemini";
import { configuredOwner } from "./identity";
export interface TaskState { reminders: Array<{ id: string; title: string; due: string; done: boolean }>; dailyBrief?: boolean; lastBriefDay?: string; brief?: { generatedAt: string; text: string }; error?: string }
export const emptyTasks = (): TaskState => ({ reminders: [] });
export function readTasks(email = configuredOwner()) { return readDocument("tasks", emptyTasks, email); }
export async function prepareDailyBrief(email = configuredOwner(), manual = false) {
  const state = await readTasks(email); const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  if ((!manual && !state.dailyBrief) || state.lastBriefDay === day) return { skipped: true };
  const claimed = await atomicDocument("brief-lock", () => ({ until: 0 }), (lock) => { if (lock.until > Date.now()) return false; lock.until = Date.now() + 300000; return true; }, email);
  if (!claimed) return { skipped: true };
  try {
    const memory = await backgroundMemory(email); const auth = await getValidGoogleAccessToken(!manual, email);
    const events = auth && (hasScope(auth.session, "https://www.googleapis.com/auth/calendar.readonly") || hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events")) ? await fetchTodayCalendarEvents(auth.accessToken, "Asia/Kolkata").catch(() => []) : [];
    const channel = auth && (hasScope(auth.session, "https://www.googleapis.com/auth/youtube.readonly") || hasScope(auth.session, "https://www.googleapis.com/auth/youtube.force-ssl")) ? (await fetchYouTubeDashboard(auth.accessToken).catch(() => ({ channel: null }))).channel : null;
    const brief = await generateGroundedMorningBrief({ watchlist: memory.watchlist, memories: memory.memories, events, channel, clientNowIso: new Date().toISOString(), timezone: "Asia/Kolkata" });
    await atomicDocument("tasks", emptyTasks, (current) => { current.lastBriefDay = day; current.brief = { generatedAt: new Date().toISOString(), text: `${brief.greeting}\n\n${brief.calendarSummary}\n\n${brief.youtubeSummary}\n\n${brief.marketBrief}` }; current.error = undefined; }, email);
    return { prepared: true };
  } catch (err) { await atomicDocument("tasks", emptyTasks, (current) => { current.error = err instanceof Error ? err.message.slice(0, 300) : "Daily preparation failed."; }, email); throw err; }
  finally { await atomicDocument("brief-lock", () => ({ until: 0 }), (lock) => { lock.until = 0; }, email); }
}
