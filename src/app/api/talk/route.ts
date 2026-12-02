import { NextRequest, NextResponse } from "next/server";
import { AccessError, requireGuestQuota } from "@/lib/access";
import { runPublicTalk } from "@/lib/gemini";
import { resolveQuickCommand } from "@/lib/quick-commands";
import { providerFailure } from "@/lib/provider-errors";
import type { ChatMessage } from "@/lib/types";
export const maxDuration = 120;
export async function POST(req: NextRequest) {
  try {
    const raw = await req.text(); if (raw.length > 32000) return NextResponse.json({ error: "Keep this voice chat request shorter." }, { status: 400 });
    let body; try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
    if (typeof body?.message !== "string" || !body.message.trim() || body.message.length > 4000) return NextResponse.json({ error: "Use a message between 1 and 4000 characters." }, { status: 400 });
    const message = body.message.trim(), quick = resolveQuickCommand(message);
    // Public talk has no memory, Google, Instagram or approved-action access.
    if (quick?.actionResult?.type === "open_url") return NextResponse.json({ reply: quick.reply, actionResult: quick.actionResult, savedMemories: [], extractedMemories: [] });
    if (quick?.newMemories.length || quick?.needsServerMemories) return NextResponse.json({ reply: "Sign in to save or use personal website memories, Boss. You can open a named app or a full website address without signing in.", savedMemories: [], extractedMemories: [] });
    await requireGuestQuota(req);
    const input: unknown[] = Array.isArray(body.history) ? body.history : [];
    const history = input.filter((turn): turn is Pick<ChatMessage, "role" | "content"> => Boolean(turn && typeof turn === "object" && "role" in turn && (turn.role === "user" || turn.role === "assistant") && "content" in turn && typeof turn.content === "string")).slice(-8).map((turn) => ({ role: turn.role, content: turn.content.slice(0, 2500) }));
    return NextResponse.json({ ...await runPublicTalk(message, history, body.research === true), actionResult: null, savedMemories: [], extractedMemories: [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AccessError) return NextResponse.json({ error: err.message }, { status: err.status });
    const failure = providerFailure(err); return NextResponse.json({ error: failure.message, retryable: failure.retryable }, { status: failure.status });
  }
}
