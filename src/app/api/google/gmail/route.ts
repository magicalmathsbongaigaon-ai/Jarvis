import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";
import { fetchInbox, fetchMailThread, GmailError } from "@/lib/gmail";
import { summarizeMail } from "@/lib/gemini";
function failure(err: unknown) { return NextResponse.json({ error: err instanceof Error ? err.message : "Gmail unavailable.", ...(err instanceof GmailError ? { code: err.code, actionUrl: err.actionUrl } : {}) }, { status: err instanceof AccessError || err instanceof GmailError ? err.status : 502, headers: { "Cache-Control": "no-store" } }); }
async function token(costly: boolean) { await requireOwner(costly); const auth = await getValidGoogleAccessToken(); if (!auth || !hasScope(auth.session, "https://www.googleapis.com/auth/gmail.readonly")) throw new GmailError("Connect Gmail and select read email access on the consent screen.", "gmail_consent_required", 401, "/api/auth/google?mode=gmail"); return auth.accessToken; }
export async function GET(req: NextRequest) { try { const accessToken = await token(false); return NextResponse.json({ messages: await fetchInbox(accessToken, req.nextUrl.searchParams.get("q") || "in:inbox") }, { headers: { "Cache-Control": "no-store" } }); } catch (err) { return failure(err); } }
export async function POST(req: NextRequest) { try { const accessToken = await token(true); const body = await req.json(); if (typeof body.threadId !== "string") throw new Error("Choose an email thread."); const messages = await fetchMailThread(accessToken, body.threadId); return NextResponse.json({ summary: await summarizeMail(messages) }, { headers: { "Cache-Control": "no-store" } }); } catch (err) { return failure(err); } }
