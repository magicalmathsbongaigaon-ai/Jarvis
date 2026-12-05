import type { PendingEmailAction } from "./types";

export interface MailItem {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to?: string;
  date: string;
  snippet: string;
  text?: string;
  labelIds?: string[];
  unread?: boolean;
  important?: boolean;
}

export interface InboxTriageItem {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  unread: boolean;
  important: boolean;
  likelyUnanswered: boolean;
  hasActionCue: boolean;
}

export class GmailError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
    public actionUrl?: string
  ) {
    super(message);
  }
}

export function gmailFailure(status: number, payload: unknown): GmailError {
  const data = payload as {
    error?: {
      errors?: Array<{ reason?: string }>;
      details?: Array<{ reason?: string }>;
      message?: string;
    };
  } | null;
  const reasons = [
    ...(data?.error?.errors || []),
    ...(data?.error?.details || []),
  ].map((item) => item.reason || "");

  if (reasons.some((r) => r === "SERVICE_DISABLED" || r === "accessNotConfigured")) {
    return new GmailError(
      "Enable Gmail API in the Google Cloud project that owns your OAuth client, then retry.",
      "gmail_api_disabled",
      403,
      "https://console.cloud.google.com/apis/library/gmail.googleapis.com"
    );
  }
  if (
    status === 401 ||
    reasons.some(
      (r) =>
        r === "insufficientPermissions" || r === "ACCESS_TOKEN_SCOPE_INSUFFICIENT"
    )
  ) {
    return new GmailError(
      "Reconnect Gmail and select the required email permission on Google's consent screen.",
      "gmail_consent_required",
      401,
      "/api/auth/google?mode=gmail"
    );
  }
  if (reasons.includes("domainPolicy")) {
    return new GmailError(
      "Your Google Workspace administrator blocks Gmail access for this app. Ask the administrator to allow it.",
      "gmail_policy_blocked",
      403
    );
  }
  if (status === 429 || reasons.some((r) => /limit|quota/i.test(r))) {
    return new GmailError(
      "Gmail's usage limit was reached. Please wait and try again.",
      "gmail_rate_limited",
      429
    );
  }
  if (status === 404) {
    return new GmailError(
      "This email thread no longer exists. Refresh your inbox.",
      "gmail_not_found",
      404
    );
  }
  return new GmailError(
    status === 403
      ? "Google refused Gmail access. Check Gmail API availability and your account's app access policy."
      : "Gmail is temporarily unavailable. Try again shortly.",
    "gmail_unavailable",
    status === 403 ? 403 : 502
  );
}

async function request<T>(
  token: string,
  resource: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/${resource}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!response.ok) {
    throw gmailFailure(response.status, await response.json().catch(() => null));
  }
  return (await response.json()) as T;
}

interface Message {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  payload?: {
    headers?: Array<{ name: string; value: string }>;
    mimeType?: string;
    body?: { data?: string };
    parts?: Message["payload"][];
  };
}

function normalize(message: Message): MailItem {
  const headers = message.payload?.headers || [];
  const header = (key: string) =>
    headers.find((h) => h.name.toLowerCase() === key)?.value || "";
  const text = (part: Message["payload"]): string => {
    if (!part) return "";
    if (part.mimeType === "text/plain" && part.body?.data) {
      return Buffer.from(part.body.data, "base64url")
        .toString("utf8")
        .slice(0, 18000);
    }
    return (part.parts || []).map(text).filter(Boolean).join("\n");
  };
  const labelIds = message.labelIds || [];
  return {
    id: message.id,
    threadId: message.threadId,
    subject: header("subject") || "(No subject)",
    from: header("from"),
    to: header("to"),
    date: header("date"),
    snippet: message.snippet || "",
    text: text(message.payload),
    labelIds,
    unread: labelIds.includes("UNREAD"),
    important: labelIds.includes("IMPORTANT"),
  };
}

export async function fetchInbox(token: string, query = "in:inbox") {
  const result = await request<{ messages?: Array<{ id: string }> }>(
    token,
    `messages?maxResults=8&q=${encodeURIComponent(query.slice(0, 300))}`
  );
  return Promise.all(
    (result.messages || []).map(async ({ id }) =>
      normalize(
        await request<Message>(
          token,
          `messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`
        )
      )
    )
  );
}

export async function fetchMailThread(token: string, id: string) {
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(id)) {
    throw new Error("Invalid Gmail thread.");
  }
  const result = await request<{ messages?: Message[] }>(
    token,
    `threads/${encodeURIComponent(id)}?format=full`
  );
  return (result.messages || []).slice(-10).map(normalize);
}

export async function triageInbox(
  token: string,
  userEmail?: string
): Promise<InboxTriageItem[]> {
  const messages = await fetchInbox(token, "in:inbox");
  const myAddr = userEmail?.toLowerCase() || "";
  const actionCueRe =
    /\b(please|kindly|urgent|deadline|asap|action required|review|approve|confirm|reply|schedule|invoice|payment|meeting)\b/i;

  return messages.map((mail) => {
    const labels = mail.labelIds || [];
    const fromLower = mail.from.toLowerCase();
    const isFromSelf = Boolean(myAddr && fromLower.includes(myAddr));
    const unread = Boolean(mail.unread || labels.includes("UNREAD"));
    const important = Boolean(
      mail.important ||
        labels.includes("IMPORTANT") ||
        labels.includes("CATEGORY_PERSONAL")
    );
    const hasActionCue = actionCueRe.test(`${mail.subject} ${mail.snippet}`);
    const likelyUnanswered =
      !isFromSelf && (unread || hasActionCue || mail.subject.toLowerCase().includes("?"));

    return {
      id: mail.id,
      threadId: mail.threadId,
      subject: mail.subject,
      from: mail.from,
      date: mail.date,
      snippet: mail.snippet,
      unread,
      important,
      likelyUnanswered,
      hasActionCue,
    };
  });
}

function sanitizeHeaderValue(value: string, maxLen: number): string {
  return value.replace(/[\r\n\0]+/g, " ").trim().slice(0, maxLen);
}

export function validateEmailDraft(draft: PendingEmailAction): PendingEmailAction {
  const to = sanitizeHeaderValue(draft.to || "", 200);
  const subject = sanitizeHeaderValue(draft.subject || "", 240);
  const body = (draft.body || "").trim().slice(0, 20_000);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) {
    throw new Error("Provide a valid single recipient email address.");
  }
  if (!subject) {
    throw new Error("Email subject is required.");
  }
  if (!body) {
    throw new Error("Email body cannot be empty.");
  }
  return {
    to,
    subject,
    body,
    ...(draft.threadId && /^[a-zA-Z0-9_-]{1,150}$/.test(draft.threadId)
      ? { threadId: draft.threadId }
      : {}),
    ...(draft.inReplyTo
      ? { inReplyTo: sanitizeHeaderValue(draft.inReplyTo, 200) }
      : {}),
  };
}

function encodeRawMime(draft: PendingEmailAction): string {
  const clean = validateEmailDraft(draft);
  const lines = [
    `To: ${clean.to}`,
    `Subject: ${clean.subject}`,
    "Content-Type: text/plain; charset=UTF-8",
    "MIME-Version: 1.0",
    ...(clean.inReplyTo ? [`In-Reply-To: ${clean.inReplyTo}`, `References: ${clean.inReplyTo}`] : []),
    "",
    clean.body,
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export async function createGmailDraft(token: string, draft: PendingEmailAction) {
  const clean = validateEmailDraft(draft);
  const raw = encodeRawMime(clean);
  return request<{ id: string; message?: { id: string; threadId?: string } }>(
    token,
    "drafts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          raw,
          ...(clean.threadId ? { threadId: clean.threadId } : {}),
        },
      }),
    }
  );
}

export async function sendGmailMessage(token: string, draft: PendingEmailAction) {
  const clean = validateEmailDraft(draft);
  const raw = encodeRawMime(clean);
  return request<{ id: string; threadId?: string }>(token, "messages/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      raw,
      ...(clean.threadId ? { threadId: clean.threadId } : {}),
    }),
  });
}
