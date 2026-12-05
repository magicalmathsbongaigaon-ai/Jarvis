import crypto from "node:crypto";
import { encryptJson, decryptJson } from "./crypto";
import { atomicDocument, readDocument } from "./durable-store";
import { isAccountAllowed } from "./identity";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  postYouTubeCommentReply,
  updateGoogleCalendarEvent,
} from "./google-apis";
import { sendGmailMessage, validateEmailDraft } from "./gmail";
import { getValidGoogleAccessToken, hasScope, readGoogleSession } from "./google-auth";
import type { AuditLogEntry, PendingCalendarEvent, PendingEmailAction } from "./types";
import { deleteMemory, getAllMemories } from "./memory-store";
import { publishMarketingDraft } from "./marketing";
import { instagramBaseUrl } from "./instagram";

type Action =
  | { kind: "calendar"; args: PendingCalendarEvent }
  | { kind: "calendar-update"; args: PendingCalendarEvent & { eventId: string } }
  | { kind: "calendar-cancel"; args: { eventId: string; title: string } }
  | { kind: "gmail-send"; args: PendingEmailAction }
  | { kind: "youtube"; args: { commentId: string; text: string } }
  | { kind: "reminder"; args: { title: string; due: string } }
  | { kind: "memory-delete"; args: { id: string; content: string } }
  | { kind: "instagram"; args: { id: string; revision: number; accountId: string } };

type Proposal = Action & { nonce: string; owner: string; expires: number };

const VALID_KINDS = new Set([
  "calendar",
  "calendar-update",
  "calendar-cancel",
  "gmail-send",
  "youtube",
  "reminder",
  "memory-delete",
  "instagram",
]);

export function validateCalendar(event: PendingCalendarEvent) {
  const start = Date.parse(event.startIso);
  const end = Date.parse(event.endIso);
  if (
    typeof event.title !== "string" ||
    !event.title.trim() ||
    event.title.length > 300 ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    end - start > 31 * 86400000
  ) {
    throw new Error("Please give a valid event title, start and end time.");
  }
  if (event.timeZone) new Intl.DateTimeFormat("en", { timeZone: event.timeZone });
  return event;
}

function summarizeAction(action: Action): string {
  switch (action.kind) {
    case "calendar":
      return `Create calendar event "${action.args.title}"`;
    case "calendar-update":
      return `Modify calendar event "${action.args.title}"`;
    case "calendar-cancel":
      return `Cancel calendar event "${action.args.title}"`;
    case "gmail-send":
      return `Send email to ${action.args.to} (${action.args.subject})`;
    case "youtube":
      return `Reply to YouTube comment ${action.args.commentId}`;
    case "reminder":
      return `Create reminder "${action.args.title}"`;
    case "memory-delete":
      return `Delete memory "${action.args.content.slice(0, 60)}"`;
    case "instagram":
      return `Publish Instagram post ${action.args.id}`;
  }
}

const initialAudit = () => ({ entries: [] as AuditLogEntry[] });

export async function recordAuditEvent(
  ownerEmail: string,
  entry: Omit<AuditLogEntry, "id" | "timestamp" | "actor">
) {
  try {
    await atomicDocument(
      "audit",
      initialAudit,
      (state) => {
        state.entries.unshift({
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          actor: ownerEmail,
          ...entry,
        });
        state.entries = state.entries.slice(0, 100);
      },
      ownerEmail
    );
  } catch {
    // Audit write is best-effort when running on stateless preview without Redis.
  }
}

export async function listAuditLog(email?: string): Promise<AuditLogEntry[]> {
  const session = email ? null : await readGoogleSession();
  const target = (email || session?.email || "").toLowerCase();
  if (!target || !isAccountAllowed(target)) return [];
  const doc = await readDocument("audit", initialAudit, target).catch(() =>
    initialAudit()
  );
  return doc.entries;
}

export async function proposeAction(action: Action) {
  const actor = await readGoogleSession();
  if (!actor?.email || !isAccountAllowed(actor.email)) {
    throw new Error("Sign in before reviewing an action.");
  }
  if (action.kind === "calendar" || action.kind === "calendar-update") {
    validateCalendar(action.args);
  }
  if (action.kind === "calendar-update" || action.kind === "calendar-cancel") {
    if (!/^[a-zA-Z0-9_-]{3,200}$/.test(action.args.eventId)) {
      throw new Error("Invalid Calendar event ID.");
    }
  }
  if (action.kind === "gmail-send") {
    action.args = validateEmailDraft(action.args);
  }
  const ownerEmail = actor.email.toLowerCase();
  await recordAuditEvent(ownerEmail, {
    kind: action.kind,
    status: "proposed",
    summary: summarizeAction(action),
  });
  return encryptJson<Proposal>({
    ...action,
    nonce: crypto.randomUUID(),
    owner: ownerEmail,
    expires: Date.now() + 10 * 60000,
  });
}

interface Receipt {
  status: "executing" | "done" | "uncertain" | "rejected";
  message?: string;
  htmlLink?: string;
  expires?: number;
}
const initial = () => ({ receipts: {} as Record<string, Receipt> });

export async function rejectProposal(token: string, reason = "Rejected by user.") {
  const actor = await readGoogleSession();
  const proposal = decryptJson<Proposal>(token);
  if (
    !proposal ||
    !actor?.email ||
    proposal.owner !== actor.email.toLowerCase() ||
    !isAccountAllowed(actor.email) ||
    !proposal.nonce ||
    !VALID_KINDS.has(proposal.kind)
  ) {
    throw new Error("This approval preview is invalid.");
  }

  await atomicDocument(
    "actions",
    initial,
    (state) => {
      if (!state.receipts[proposal.nonce]) {
        state.receipts[proposal.nonce] = {
          status: "rejected",
          message: reason,
          expires: proposal.expires,
        };
      }
    },
    proposal.owner
  ).catch(() => {});

  await recordAuditEvent(proposal.owner, {
    kind: proposal.kind,
    status: "rejected",
    summary: summarizeAction(proposal),
    detail: reason,
  });

  return { status: "rejected" as const, message: "Action cancelled. Nothing was submitted." };
}

export async function executeApproved(token: string) {
  const actor = await readGoogleSession();
  const proposal = decryptJson<Proposal>(token);
  if (
    !proposal ||
    !actor?.email ||
    proposal.owner !== actor.email.toLowerCase() ||
    !isAccountAllowed(actor.email) ||
    proposal.expires < Date.now() ||
    !proposal.nonce ||
    !VALID_KINDS.has(proposal.kind)
  ) {
    throw new Error(
      "This approval expired or is invalid. Ask Jarvis for a fresh preview."
    );
  }

  const needsGoogle =
    proposal.kind === "calendar" ||
    proposal.kind === "calendar-update" ||
    proposal.kind === "calendar-cancel" ||
    proposal.kind === "gmail-send" ||
    proposal.kind === "youtube";

  const auth = needsGoogle ? await getValidGoogleAccessToken() : null;
  if (needsGoogle && !auth) {
    throw new Error("Reconnect Google before approving this action.");
  }
  if (
    (proposal.kind === "calendar" ||
      proposal.kind === "calendar-update" ||
      proposal.kind === "calendar-cancel") &&
    !hasScope(auth!.session, "https://www.googleapis.com/auth/calendar.events")
  ) {
    throw new Error(
      "Grant Calendar write access in Workspace, then approve a fresh preview."
    );
  }
  if (
    proposal.kind === "gmail-send" &&
    !hasScope(auth!.session, "https://www.googleapis.com/auth/gmail.send")
  ) {
    throw new Error(
      "Grant Gmail send access in Workspace, then approve a fresh preview."
    );
  }
  if (
    proposal.kind === "youtube" &&
    !hasScope(auth!.session, "https://www.googleapis.com/auth/youtube.force-ssl")
  ) {
    throw new Error("Grant YouTube write access in Workspace first.");
  }

  const previous = await atomicDocument(
    "actions",
    initial,
    (state) => {
      const receipt = state.receipts[proposal.nonce];
      if (receipt) return receipt;
      state.receipts[proposal.nonce] = {
        status: "executing",
        expires: proposal.expires,
      };
      return null;
    },
    proposal.owner
  );
  if (previous) {
    if (previous.status === "done") return previous;
    throw new Error(
      "This action was already submitted. Check its result before requesting another action."
    );
  }

  let receipt: Receipt;
  try {
    if (proposal.kind === "instagram") {
      receipt = await publishMarketingDraft(
        proposal.args.id,
        proposal.args.revision,
        instagramBaseUrl(),
        proposal.owner,
        proposal.args.accountId
      );
    } else if (proposal.kind === "calendar") {
      const result = await createGoogleCalendarEvent(
        auth!.accessToken,
        validateCalendar(proposal.args)
      );
      receipt = {
        status: "done",
        message: `Added "${result.summary}" to your Calendar, Boss.`,
        htmlLink: result.htmlLink,
      };
    } else if (proposal.kind === "calendar-update") {
      const valid = validateCalendar(proposal.args);
      const result = await updateGoogleCalendarEvent(
        auth!.accessToken,
        proposal.args.eventId,
        valid
      );
      receipt = {
        status: "done",
        message: `Updated "${result.summary}" on your Calendar, Boss.`,
        htmlLink: result.htmlLink,
      };
    } else if (proposal.kind === "calendar-cancel") {
      await deleteGoogleCalendarEvent(auth!.accessToken, proposal.args.eventId);
      receipt = {
        status: "done",
        message: `Cancelled "${proposal.args.title}" from your Calendar, Boss.`,
      };
    } else if (proposal.kind === "gmail-send") {
      const clean = validateEmailDraft(proposal.args);
      await sendGmailMessage(auth!.accessToken, clean);
      receipt = {
        status: "done",
        message: `Email sent to ${clean.to}, Boss.`,
      };
    } else if (proposal.kind === "youtube") {
      await postYouTubeCommentReply(
        auth!.accessToken,
        proposal.args.commentId,
        proposal.args.text
      );
      receipt = {
        status: "done",
        message: "YouTube confirmed your reply, Boss.",
      };
    } else if (proposal.kind === "memory-delete") {
      const memory = (await getAllMemories()).find(
        (item) => item.id === proposal.args.id
      );
      if (!memory || memory.content !== proposal.args.content) {
        throw new Error("This memory changed. Review a fresh deletion preview.");
      }
      await deleteMemory(memory.id);
      receipt = {
        status: "done",
        message: "The reviewed memory was deleted, Boss.",
      };
    } else {
      await atomicDocument(
        "tasks",
        () => ({
          reminders: [] as Array<{
            id: string;
            title: string;
            due: string;
            done: boolean;
          }>,
        }),
        (state) => {
          if (!state.reminders.some((r) => r.id === proposal.nonce)) {
            state.reminders.push({
              id: proposal.nonce,
              ...proposal.args,
              done: false,
            });
          }
        },
        proposal.owner
      );
      receipt = {
        status: "done",
        message:
          "Reminder saved, Boss. It will appear in your Tasks panel when due.",
      };
    }
  } catch (err) {
    await atomicDocument(
      "actions",
      initial,
      (state) => {
        state.receipts[proposal.nonce] = {
          status: "uncertain",
          expires: proposal.expires,
          message: "Check the destination before retrying.",
        };
      },
      proposal.owner
    );
    await recordAuditEvent(proposal.owner, {
      kind: proposal.kind,
      status: "uncertain",
      summary: summarizeAction(proposal),
      detail: err instanceof Error ? err.message : "Action failed",
    });
    throw new Error(
      `${err instanceof Error ? err.message : "The action was not confirmed."} Check the destination before retrying; duplicate submission is blocked.`
    );
  }

  await atomicDocument(
    "actions",
    initial,
    (state) => {
      state.receipts[proposal.nonce] = { ...receipt, expires: proposal.expires };
      for (const [id, old] of Object.entries(state.receipts)) {
        if (old.expires && old.expires < Date.now()) delete state.receipts[id];
      }
    },
    proposal.owner
  ).catch(() => {
    throw new Error(
      "The destination accepted this action, but its receipt could not be saved. Check the destination; do not submit it again."
    );
  });

  await recordAuditEvent(proposal.owner, {
    kind: proposal.kind,
    status: "done",
    summary: summarizeAction(proposal),
    detail: receipt.message,
  });

  return receipt;
}
