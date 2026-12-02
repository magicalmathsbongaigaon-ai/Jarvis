import { registerSchedule } from "@/lib/scheduler";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { atomicDocument, cloudStorageConfigured } from "@/lib/durable-store";
import { readMarketing, emptyMarketing, validateBrand, prepareMarketingDraft, editDraft, marketingMediaUrl } from "@/lib/marketing";
import { instagramConfig, instagramBaseUrl, readInstagramConnection, requireInstagram, InstagramError, readInstagramInbox } from "@/lib/instagram";
import { proposeAction } from "@/lib/actions";
import { summarizeInstagramInbox } from "@/lib/gemini";
export const maxDuration = 120;
function failure(err: unknown) { return NextResponse.json({ error: err instanceof Error ? err.message : "Marketing request failed." }, { status: err instanceof AccessError || err instanceof InstagramError ? err.status : 400, headers: { "Cache-Control": "no-store" } }); }
export async function GET(req: NextRequest) {
  try {
    const user = await requireOwner(), email = user.email!.toLowerCase();
    if (req.nextUrl.searchParams.get("view") === "inbox") return NextResponse.json({ conversations: await readInstagramInbox() }, { headers: { "Cache-Control": "no-store" } });
    const state = await readMarketing(), config = instagramConfig();
    let connection, connectionError: string | undefined;
    try { connection = await readInstagramConnection(); } catch (err) { connectionError = err instanceof Error ? err.message : "Reconnect Instagram."; }
    return NextResponse.json({ ...state, drafts: state.drafts.map((draft) => ({ ...draft, imageUrl: marketingMediaUrl(draft, "", email) })), connection: connection ? { username: connection.username, expires: connection.expires, canPublish: connection.scopes.includes("instagram_business_content_publish"), canReadMessages: connection.scopes.includes("instagram_business_manage_messages") } : null, connectionError, setup: { appConfigured: Boolean(config.appId && config.appSecret), storageConfigured: cloudStorageConfigured(), callbackUrl: `${instagramBaseUrl()}/api/auth/instagram/callback`, username: state.brand.username || "your account" } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return failure(err); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requireOwner(), email = user.email!.toLowerCase();
    const text = await req.text(); if (text.length > 15000) throw new Error("Marketing request is too large.");
    const body = JSON.parse(text) as Record<string, unknown>;
    if (body.mode === "generate") { await requireOwner(true); return NextResponse.json(await prepareMarketingDraft(false, typeof body.wishes === "string" ? body.wishes : "")); }
    if (body.mode === "settings") {
      const brand = validateBrand(body.brand); if (typeof body.dailyEnabled !== "boolean") throw new Error("Choose whether daily drafts are enabled.");
      await atomicDocument("marketing", () => emptyMarketing(email), (state) => { state.brand = brand; state.dailyEnabled = body.dailyEnabled as boolean; }, email);
      try { await registerSchedule(email, "instagram", body.dailyEnabled as boolean); } catch (err) { await atomicDocument("marketing", () => emptyMarketing(email), (state) => { state.dailyEnabled = false; }, email); throw err; }
      return NextResponse.json({ message: "Brand settings saved. Daily drafts require your approval before publishing." });
    }
    if (body.mode === "edit") {
      if (typeof body.id !== "string" || typeof body.revision !== "number") throw new Error("Choose a current preview.");
      await atomicDocument("marketing", () => emptyMarketing(email), (state) => editDraft(state, body.id as string, body.revision as number, body), email);
      return NextResponse.json({ message: "Preview saved. Older approvals are invalid." });
    }
    if (body.mode === "proposal") {
      const connection = await requireInstagram("instagram_business_content_publish");
      const draft = (await readMarketing()).drafts.find((d) => d.id === body.id && d.revision === body.revision && d.status === "draft");
      if (!draft) throw new Error("Refresh Marketing and review the latest draft.");
      return NextResponse.json({ approvalToken: await proposeAction({ kind: "instagram", args: { id: draft.id, revision: draft.revision, accountId: connection.accountId } }) });
    }
    if (body.mode === "summarize-inbox") {
      await requireOwner(true); const connection = await requireInstagram("instagram_business_manage_messages");
      return NextResponse.json({ summary: await summarizeInstagramInbox(await readInstagramInbox(), connection.accountId) });
    }
    throw new Error("Choose a supported marketing action.");
  } catch (err) { return failure(err); }
}
