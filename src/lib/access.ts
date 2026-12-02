import crypto from "node:crypto";
import { readGoogleSession } from "./google-auth";
import { isAccountAllowed, isWorkspaceOwner } from "./identity";
import { cloudStorageConfigured, redisCommand, documentKey } from "./durable-store";
export class AccessError extends Error { constructor(message: string, public status: number) { super(message); } }
const windows = new Map<string, { count: number; end: number }>();
export async function requireOwner(costly = false) {
  const session = await readGoogleSession();
  if (!session?.email) throw new AccessError("Connect your Google account in Workspace to use your private Jarvis.", 401);
  if (!isAccountAllowed(session.email)) throw new AccessError("This Google account is not on this Jarvis's allowed account list.", 403);
  if (costly) await consumeAiQuota(session.email.toLowerCase());
  return session;
}
export async function consumeAiQuota(account: string, minuteLimit = 20) {
    const key = `${documentKey("quota", account)}:${Math.floor(Date.now() / 60000)}`; let count: number;
    if (cloudStorageConfigured()) count = await redisCommand<number>(["EVAL", "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],65) end; return n", 1, key]);
    else { const current = windows.get(account); const next = current && current.end > Date.now() ? { ...current, count: current.count + 1 } : { count: 1, end: Date.now() + 60000 }; windows.set(account, next); count = next.count; }
    if (count > minuteLimit) throw new AccessError("Please wait a minute before more AI requests, Boss.", 429);
    const budget = Math.min(10000, Math.max(1, Number(process.env.JARVIS_AI_DAILY_LIMIT) || 300));
    const day = Math.floor(Date.now() / 86400000), budgetKey = `${documentKey("quota")}:daily:${day}`;
    let used: number;
    if (cloudStorageConfigured()) used = await redisCommand<number>(["EVAL", "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],172800) end; return n", 1, budgetKey]);
    else { const key = `budget:${day}`, previous = windows.get(key); used = (previous?.count || 0) + 1; windows.set(key, { count: used, end: (day + 1) * 86400000 }); }
    if (used > budget) throw new AccessError("This Jarvis reached its shared daily AI request limit. Please try again tomorrow.", 429);
  }

export async function requireGuestQuota(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") throw new AccessError("Open Jarvis directly to use voice chat.", 403);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new AccessError("Open Jarvis directly to use voice chat.", 403);
  const ip = process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-real-ip") || "public" : "local-public";
  const id = crypto.createHmac("sha256", process.env.SESSION_SECRET || "jarvis-public-quota").update(ip.slice(0, 200)).digest("hex");
  await consumeAiQuota(`guest:${id}`, 8);
}
export async function requireWorkspaceOwner(costly = false) {
  const session = await requireOwner(costly);
  if (!isWorkspaceOwner(session.email)) throw new AccessError("Gamezone marketing and Instagram access are reserved for the primary business account.", 403);
  return session;
}
