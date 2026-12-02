import crypto from "node:crypto";
import { encryptJson, decryptJson } from "./crypto";
import { atomicDocument } from "./durable-store";
import { configuredOwner } from "./identity";
import { createGoogleCalendarEvent, postYouTubeCommentReply } from "./google-apis";
import { getValidGoogleAccessToken, hasScope } from "./google-auth";
import type { PendingCalendarEvent } from "./types";
import { deleteMemory, getAllMemories } from "./memory-store";

type Action = { kind: "calendar"; args: PendingCalendarEvent } | { kind: "youtube"; args: { commentId: string; text: string } } | { kind: "reminder"; args: { title: string; due: string } } | { kind: "memory-delete"; args: { id: string; content: string } };
type Proposal = Action & { nonce: string; owner: string; expires: number };
export function validateCalendar(event: PendingCalendarEvent) {
  const start = Date.parse(event.startIso), end = Date.parse(event.endIso);
  if (typeof event.title !== "string" || !event.title.trim() || event.title.length > 300 || !Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 31 * 86400000) throw new Error("Please give a valid event title, start and end time.");
  if (event.timeZone) new Intl.DateTimeFormat("en", { timeZone: event.timeZone });
  return event;
}
export function proposeAction(action: Action) {
  if (action.kind === "calendar") validateCalendar(action.args);
  return encryptJson<Proposal>({ ...action, nonce: crypto.randomUUID(), owner: configuredOwner(), expires: Date.now() + 10 * 60000 });
}
interface Receipt { status: "executing" | "done" | "uncertain"; message?: string; htmlLink?: string; expires?: number }
const initial = () => ({ receipts: {} as Record<string, Receipt> });
export async function executeApproved(token: string) {
  const proposal = decryptJson<Proposal>(token);
  if (!proposal || proposal.owner !== configuredOwner() || proposal.expires < Date.now() || !proposal.nonce || !["calendar", "youtube", "reminder", "memory-delete"].includes(proposal.kind)) throw new Error("This approval expired or is invalid. Ask Jarvis for a fresh preview.");
  const needsGoogle = proposal.kind === "calendar" || proposal.kind === "youtube";
  const auth = needsGoogle ? await getValidGoogleAccessToken() : null;
  if (needsGoogle && !auth) throw new Error("Reconnect Google before approving this action.");
  if (proposal.kind === "calendar" && !hasScope(auth!.session, "https://www.googleapis.com/auth/calendar.events")) throw new Error("Grant Calendar write access in Workspace, then approve a fresh preview.");
  if (proposal.kind === "youtube" && !hasScope(auth!.session, "https://www.googleapis.com/auth/youtube.force-ssl")) throw new Error("Grant YouTube write access in Workspace first.");
  const previous = await atomicDocument("actions", initial, (state) => {
    const receipt = state.receipts[proposal.nonce]; if (receipt) return receipt;
    state.receipts[proposal.nonce] = { status: "executing", expires: proposal.expires }; return null;
  });
  if (previous) { if (previous.status === "done") return previous; throw new Error("This action was already submitted. Check its result before requesting another action."); }
  let receipt: Receipt;
  try {
    if (proposal.kind === "calendar") { const result = await createGoogleCalendarEvent(auth!.accessToken, validateCalendar(proposal.args)); receipt = { status: "done", message: `Added “${result.summary}” to your Calendar, Boss.`, htmlLink: result.htmlLink }; }
    else if (proposal.kind === "youtube") { await postYouTubeCommentReply(auth!.accessToken, proposal.args.commentId, proposal.args.text); receipt = { status: "done", message: "YouTube confirmed your reply, Boss." }; }
    else if (proposal.kind === "memory-delete") { const memory = (await getAllMemories()).find((item) => item.id === proposal.args.id); if (!memory || memory.content !== proposal.args.content) throw new Error("This memory changed. Review a fresh deletion preview."); await deleteMemory(memory.id); receipt = { status: "done", message: "The reviewed memory was deleted, Boss." }; }
    else { await atomicDocument("tasks", () => ({ reminders: [] as Array<{ id: string; title: string; due: string; done: boolean }> }), (state) => { if (!state.reminders.some((r) => r.id === proposal.nonce)) state.reminders.push({ id: proposal.nonce, ...proposal.args, done: false }); }); receipt = { status: "done", message: "Reminder saved, Boss. It will appear in your Tasks panel when due." }; }
  } catch (err) {
    await atomicDocument("actions", initial, (state) => { state.receipts[proposal.nonce] = { status: "uncertain", expires: proposal.expires, message: "Check the destination before retrying." }; });
    throw new Error(`${err instanceof Error ? err.message : "The action was not confirmed."} Check the destination before retrying; duplicate submission is blocked.`);
  }
  await atomicDocument("actions", initial, (state) => { state.receipts[proposal.nonce] = { ...receipt, expires: proposal.expires }; for (const [id, old] of Object.entries(state.receipts)) if (old.expires && old.expires < Date.now()) delete state.receipts[id]; }).catch(() => { throw new Error("The destination accepted this action, but its receipt could not be saved. Check the destination; do not submit it again."); });
  return receipt;
}
