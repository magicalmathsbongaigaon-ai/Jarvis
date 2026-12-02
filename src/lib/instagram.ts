import { accountEmail } from "./account-context";
import { atomicDocument, readDocument } from "./durable-store";
import { encryptJson, decryptJson } from "./crypto";

export const INSTAGRAM_SCOPES = ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_messages"];
export interface InstagramConnection { token: string; accountId: string; username: string; expires: number; scopes: string[]; refreshedAt: number }
const empty = () => ({ encrypted: "" });
export function instagramConfig() {
  const version = process.env.INSTAGRAM_API_VERSION || "v27.0";
  if (!/^v\d+\.\d+$/.test(version)) throw new Error("Invalid Instagram API version.");
  return { appId: process.env.INSTAGRAM_APP_ID?.trim() || "", appSecret: process.env.INSTAGRAM_APP_SECRET?.trim() || "", username: (process.env.INSTAGRAM_USERNAME || "ps_gamezonee").replace(/^@/, "").toLowerCase(), version };
}
export function instagramBaseUrl() {
  const url = new URL(process.env.APP_URL || (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : "https://jarvis-yyuy.vercel.app"));
  if (url.username || url.password || (process.env.NODE_ENV === "production" && (url.protocol !== "https:" || /^(localhost|127\.|\[::1\])/.test(url.hostname)))) throw new Error("Set APP_URL to your public HTTPS deployment URL.");
  return url.origin;
}
export class InstagramError extends Error { constructor(message: string, public status = 502) { super(message); } }
export async function instagramRequest<T>(token: string, path: string, params: Record<string, string> = {}, method: "GET" | "POST" = "GET"): Promise<T> {
  if (!/^[a-zA-Z0-9_.-]+(?:\/[a-z_]+)?$/.test(path)) throw new Error("Invalid Instagram resource.");
  const url = new URL(`https://graph.instagram.com/${instagramConfig().version}/${path}`);
  if (method === "GET") for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: method === "POST" ? new URLSearchParams(params) : undefined, cache: "no-store", signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({})) as T & { error?: { code?: number } };
  if (!response.ok || data.error) {
    if (data.error?.code === 190 || response.status === 401) throw new InstagramError("Instagram authorization expired or was revoked. Reconnect Instagram in Marketing.", 401);
    if ([10, 200].includes(data.error?.code || 0) || response.status === 403) throw new InstagramError("Meta denied this permission. Check the app role, granted permissions and Instagram message-access settings, then reconnect.", 403);
    if (response.status === 429 || [4, 32, 80002].includes(data.error?.code || 0)) throw new InstagramError("Instagram's rate limit was reached. Please wait before trying again.", 429);
    throw new InstagramError("Instagram did not confirm the request. Check Instagram before retrying any publish action.");
  }
  return data;
}
export async function saveInstagramConnection(connection: InstagramConnection, account?: string) {
  const email = await accountEmail(account);
  if (!/^[a-zA-Z0-9_.]{1,30}$/.test(connection.username) || !/^\d+$/.test(connection.accountId) || !connection.token) throw new Error("Invalid Instagram connection.");
  await atomicDocument("instagram-auth", empty, (state) => { state.encrypted = encryptJson(connection); }, email);
}
export async function disconnectInstagram() { const email = await accountEmail(); await atomicDocument("instagram-auth", empty, (state) => { state.encrypted = ""; }, email); }
export async function readInstagramConnection(refresh = true, account?: string): Promise<InstagramConnection | null> {
  const email = await accountEmail(account);
  const stored = await readDocument("instagram-auth", empty, email);
  let connection = stored.encrypted ? decryptJson<InstagramConnection>(stored.encrypted) : null;
  if (!connection) return null;
  if (connection.expires <= Date.now()) throw new InstagramError("Reconnect your Instagram business account in Marketing.", 401);
  // Long-lived tokens can be refreshed only after 24 hours and before expiry.
  if (refresh && connection.expires < Date.now() + 10 * 86400000 && connection.refreshedAt < Date.now() - 86400000) {
    const url = new URL("https://graph.instagram.com/refresh_access_token"); url.searchParams.set("grant_type", "ig_refresh_token"); url.searchParams.set("access_token", connection.token);
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    const data = await response.json() as { access_token?: string; expires_in?: number };
    if (!response.ok || !data.access_token || !data.expires_in) throw new InstagramError("Instagram token renewal failed. Reconnect Instagram.", 401);
    const renewed = { ...connection, token: data.access_token, expires: Date.now() + data.expires_in * 1000, refreshedAt: Date.now() };
    // A disconnect or a new login while refresh was in flight must win.
    const saved = await atomicDocument("instagram-auth", empty, (state) => { if (state.encrypted !== stored.encrypted) return false; state.encrypted = encryptJson(renewed); return true; }, email);
    if (!saved) return readInstagramConnection(false, email);
    connection = renewed;
  }
  return connection;
}
export async function requireInstagram(scope: string, account?: string) {
  const connection = await readInstagramConnection(true, account);
  if (!connection) throw new InstagramError("Connect your Instagram professional account in Marketing first.", 401);
  if (!connection.scopes.includes(scope)) throw new InstagramError("Reconnect Instagram and grant the requested publishing or message permission.", 403);
  return connection;
}
export interface InstagramMessage { id: string; message?: string; created_time?: string; from?: { id?: string; username?: string } }
export interface InstagramConversation { id: string; updated_time?: string; participants?: { data?: Array<{ id: string; username?: string }> }; messages?: { data?: InstagramMessage[] } }
export async function readInstagramInbox(account?: string) {
  const connection = await requireInstagram("instagram_business_manage_messages", account);
  const result = await instagramRequest<{ data?: InstagramConversation[] }>(connection.token, `${connection.accountId}/conversations`, { platform: "instagram", fields: "id,updated_time,participants,messages.limit(10){id,message,created_time,from}", limit: "10" });
  // Return only this response; never follow untrusted pagination URLs or send messages.
  return (result.data || []).slice(0, 10);
}
