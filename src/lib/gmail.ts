export interface MailItem { id: string; threadId: string; subject: string; from: string; date: string; snippet: string; text?: string }
async function request<T>(token: string, resource: string) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${resource}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(response.status === 403 ? "Grant Gmail read-only access in Workspace first." : "Gmail is unavailable or authorization expired. Reconnect Google and try again.");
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
