import { readGoogleSession } from "./google-auth";
import { configuredOwner } from "./identity";
import { cloudStorageConfigured, redisCommand, documentKey } from "./durable-store";
export class AccessError extends Error { constructor(message: string, public status: number) { super(message); } }
const windows = new Map<string, { count: number; end: number }>();
export async function requireOwner(costly = false) {
  const session = await readGoogleSession();
  if (!session?.email) throw new AccessError("Connect your Google account in Workspace to use your private Jarvis.", 401);
  if (session.email.toLowerCase() !== configuredOwner()) throw new AccessError("Connect the configured owner's Google account to use this Jarvis.", 403);
  if (costly) {
    const key = `${documentKey("quota")}:${Math.floor(Date.now() / 60000)}`; let count: number;
    if (cloudStorageConfigured()) count = await redisCommand<number>(["EVAL", "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],65) end; return n", 1, key]);
    else { const current = windows.get("owner"); const next = current && current.end > Date.now() ? { ...current, count: current.count + 1 } : { count: 1, end: Date.now() + 60000 }; windows.set("owner", next); count = next.count; }
    if (count > 20) throw new AccessError("Please wait a minute before more AI requests, Boss.", 429);
  }
  return session;
}
