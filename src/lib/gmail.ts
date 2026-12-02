export interface MailItem { id: string; threadId: string; subject: string; from: string; date: string; snippet: string; text?: string }
export class GmailError extends Error {
  constructor(message: string, public code: string, public status: number, public actionUrl?: string) { super(message); }
}
export function gmailFailure(status: number, payload: unknown): GmailError {
  const data = payload as { error?: { errors?: Array<{ reason?: string }>; details?: Array<{ reason?: string }>; message?: string } } | null;
  const reasons = [...(data?.error?.errors || []), ...(data?.error?.details || [])].map((item) => item.reason || "");
  if (reasons.some((r) => r === "SERVICE_DISABLED" || r === "accessNotConfigured")) return new GmailError("Enable Gmail API in the Google Cloud project that owns your OAuth client, then retry Read inbox.", "gmail_api_disabled", 403, "https://console.cloud.google.com/apis/library/gmail.googleapis.com");
  if (status === 401 || reasons.some((r) => r === "insufficientPermissions" || r === "ACCESS_TOKEN_SCOPE_INSUFFICIENT")) return new GmailError("Reconnect Gmail and select the read email permission on Google's consent screen.", "gmail_consent_required", 401, "/api/auth/google?mode=gmail");
  if (reasons.includes("domainPolicy")) return new GmailError("Your Google Workspace administrator blocks Gmail access for this app. Ask the administrator to allow it.", "gmail_policy_blocked", 403);
  if (status === 429 || reasons.some((r) => /limit|quota/i.test(r))) return new GmailError("Gmail's usage limit was reached. Please wait and try again.", "gmail_rate_limited", 429);
  if (status === 404) return new GmailError("This email thread no longer exists. Refresh your inbox.", "gmail_not_found", 404);
  return new GmailError(status === 403 ? "Google refused Gmail access. Check Gmail API availability and your account's app access policy." : "Gmail is temporarily unavailable. Try again shortly.", "gmail_unavailable", status === 403 ? 403 : 502);
}
async function request<T>(token: string, resource: string) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${resource}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw gmailFailure(response.status, await response.json().catch(() => null));
  return await response.json() as T;
}
interface Message { id: string; threadId: string; snippet?: string; payload?: { headers?: Array<{ name: string; value: string }>; mimeType?: string; body?: { data?: string }; parts?: Message["payload"][] } }
function normalize(message: Message): MailItem {
  const headers = message.payload?.headers || [];
  const header = (key: string) => headers.find((h) => h.name.toLowerCase() === key)?.value || "";
  const text = (part: Message["payload"]): string => { if (!part) return ""; if (part.mimeType === "text/plain" && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8").slice(0, 18000); return (part.parts || []).map(text).filter(Boolean).join("\n"); };
  return { id: message.id, threadId: message.threadId, subject: header("subject") || "(No subject)", from: header("from"), date: header("date"), snippet: message.snippet || "", text: text(message.payload) };
}
export async function fetchInbox(token: string, query = "in:inbox") {
  const result = await request<{ messages?: Array<{ id: string }> }>(token, `messages?maxResults=8&q=${encodeURIComponent(query.slice(0, 300))}`);
  return Promise.all((result.messages || []).map(async ({ id }) => normalize(await request<Message>(token, `messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`))));
}
export async function fetchMailThread(token: string, id: string) {
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(id)) throw new Error("Invalid Gmail thread.");
  const result = await request<{ messages?: Message[] }>(token, `threads/${encodeURIComponent(id)}?format=full`);
  return (result.messages || []).slice(-10).map(normalize);
}
