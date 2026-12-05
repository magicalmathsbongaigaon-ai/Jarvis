import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { getAiProviderStatus } from "@/lib/ai-provider";
import { isAccountAllowed, isWorkspaceOwner } from "@/lib/identity";
import { hasScope, readGoogleSession } from "@/lib/google-auth";
import { hasServerMemoryPersistence } from "@/lib/memory-store";
import type { AppStatusResponse } from "@/lib/types";

export async function GET() {
  const env = getServerEnv();
  const session = await readGoogleSession();
  const aiProviders = getAiProviderStatus();

  const payload: AppStatusResponse = {
    ownerAllowed: isAccountAllowed(session?.email),
    isWorkspaceOwner: isWorkspaceOwner(session?.email),
    hasGmailRead: hasScope(session, "https://www.googleapis.com/auth/gmail.readonly"),
    hasGmailSend: hasScope(session, "https://www.googleapis.com/auth/gmail.send"),
    hasGeminiKey: Boolean(env.geminiApiKey),
    hasOpenAIKey: Boolean(env.openaiApiKey),
    aiProviders,
    hasElevenLabs: Boolean(env.elevenLabsApiKey && env.elevenLabsVoiceId),
    hasGoogleOAuthConfig: Boolean(env.googleClientId && env.googleClientSecret),
    hasServerMemoryStore: hasServerMemoryPersistence(),
    google: {
      connected: Boolean(session),
      email: session?.email,
      name: session?.name,
      picture: session?.picture,
      scopes: session?.scopes || [],
      hasCalendarRead:
        hasScope(session, "https://www.googleapis.com/auth/calendar.readonly") ||
        hasScope(session, "https://www.googleapis.com/auth/calendar.events"),
      hasCalendarWrite: hasScope(
        session,
        "https://www.googleapis.com/auth/calendar.events"
      ),
      hasYouTubeRead:
        hasScope(session, "https://www.googleapis.com/auth/youtube.readonly") ||
        hasScope(session, "https://www.googleapis.com/auth/youtube.force-ssl"),
      hasYouTubeWrite: hasScope(
        session,
        "https://www.googleapis.com/auth/youtube.force-ssl"
      ),
    },
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
