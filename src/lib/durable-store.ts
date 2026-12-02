import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { getServerEnv } from "./env";
import { configuredOwner } from "./identity";
export function cloudStorageConfigured() { const env = getServerEnv(); return Boolean(env.redisUrl && env.redisToken); }
export function documentKey(namespace: string, email = configuredOwner()) {
  if (!/^[a-z0-9-]+$/.test(namespace)) throw new Error("Invalid storage namespace.");
  return `jarvis:v3:${crypto.createHash("sha256").update(email.toLowerCase()).digest("hex")}:${namespace}`;
}
export async function redisCommand<T>(command: (string | number)[]): Promise<T> {
  const { redisUrl, redisToken } = getServerEnv();
  if (!redisUrl || !redisToken) throw new Error("Add Upstash Redis in Vercel to enable cloud persistence.");
  const response = await fetch(redisUrl, { method: "POST", headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" }, body: JSON.stringify(command), cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Cloud storage is unavailable. Your change was not confirmed.");
  const data = await response.json() as { result: T; error?: string };
  if (data.error) throw new Error("Cloud storage rejected this operation."); return data.result;
}
async function snapshot<T>(namespace: string, initial: () => T, email?: string): Promise<{ data: T; raw: string | null }> {
  let raw: string | null;
  if (cloudStorageConfigured()) raw = await redisCommand<string | null>(["GET", documentKey(namespace, email)]);
  else if (process.env.VERCEL) raw = null;
  else { try { raw = await fs.readFile(path.join(process.cwd(), `.jarvis-${documentKey(namespace, email).split(":")[2]}-${namespace}.json`), "utf8"); } catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; raw = null; } }
  return { data: raw === null ? initial() : JSON.parse(raw) as T, raw };
}
export async function readDocument<T>(namespace: string, initial: () => T, email?: string): Promise<T> { return (await snapshot(namespace, initial, email)).data; }
const localQueues = new Map<string, Promise<unknown>>();
export async function atomicDocument<T, R>(namespace: string, initial: () => T, update: (data: T) => R, email?: string): Promise<R> {
  const key = documentKey(namespace, email);
  if (cloudStorageConfigured()) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { data, raw } = await snapshot(namespace, initial, email); const result = update(data);
      const saved = await redisCommand<number>(["EVAL", "local v=redis.call('GET',KEYS[1]); if (v==false and ARGV[1]=='__nil__') or v==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2]); return 1 end; return 0", 1, key, raw ?? "__nil__", JSON.stringify(data)]);
      if (saved === 1) return result;
    }
    throw new Error("Another device is updating this information. Please retry.");
  }
  if (process.env.VERCEL) throw new Error("Cloud storage is not configured. This change can only be kept on this device.");
  const previous = localQueues.get(key) || Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => { const { data } = await snapshot(namespace, initial, email); const result = update(data); const target = path.join(process.cwd(), `.jarvis-${key.split(":")[2]}-${namespace}.json`); const temp = `${target}.${crypto.randomUUID()}.tmp`; await fs.writeFile(temp, JSON.stringify(data), "utf8"); await fs.rename(temp, target); return result; });
  localQueues.set(key, operation); try { return await operation; } finally { if (localQueues.get(key) === operation) localQueues.delete(key); }
}
