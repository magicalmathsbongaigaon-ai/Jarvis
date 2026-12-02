import { NextRequest, NextResponse } from "next/server";
import { runJarvisChat } from "@/lib/gemini";
import {
  createGoogleCalendarEvent,
  fetchTodayCalendarEvents,
  fetchYouTubeDashboard,
} from "@/lib/google-apis";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";
import {
  addMemoriesBatch,
  getAllMemories,
  mergeMemories,
} from "@/lib/memory-store";
import type {
  ChatActionResult,
  ChatMessage,
  MemoryItem,
} from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      message?: string;
      history?: Pick<ChatMessage, "role" | "content">[];
      memories?: MemoryItem[];
      clientNowIso?: string;
      timezone?: string;
    };

    const message = body.message?.trim();
    if (!message) {
      return NextResponse.json(
        { error: "Message is required." },
        { status: 400 }
      );
    }

    const timezone = body.timezone || "Asia/Kolkata";
    const clientNowIso = body.clientNowIso || new Date().toISOString();

    const serverMemories = await getAllMemories();
    const combinedMemories = mergeMemories(
      serverMemories,
      Array.isArray(body.memories) ? body.memories : []
    );

    // Lightly enrich with live Google data if user is connected & mentions schedule or YouTube
    let calendarEvents = undefined;
    let youtubeChannel = undefined;
    const googleAuth = await getValidGoogleAccessToken();

    if (googleAuth) {
      const lower = message.toLowerCase();
      if (
        (lower.includes("calendar") ||
          lower.includes("meeting") ||
          lower.includes("schedule") ||
          lower.includes("aaj") ||
          lower.includes("kal") ||
          lower.includes("today")) &&
        (hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/calendar.readonly"
        ) ||
          hasScope(
            googleAuth.session,
            "https://www.googleapis.com/auth/calendar.events"
          ))
      ) {
        try {
          calendarEvents = await fetchTodayCalendarEvents(
            googleAuth.accessToken,
            timezone
          );
        } catch {
          // Non-fatal
        }
      }

      if (
        (lower.includes("youtube") ||
          lower.includes("channel") ||
          lower.includes("video") ||
          lower.includes("subscriber") ||
          lower.includes("comment")) &&
        (hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/youtube.readonly"
        ) ||
          hasScope(
            googleAuth.session,
            "https://www.googleapis.com/auth/youtube.force-ssl"
          ))
      ) {
        try {
          const yt = await fetchYouTubeDashboard(googleAuth.accessToken);
          youtubeChannel = yt.channel;
        } catch {
          // Non-fatal
        }
      }
    }

    const result = await runJarvisChat({
      message,
      history: Array.isArray(body.history) ? body.history : [],
      memories: combinedMemories,
      clientNowIso,
      timezone,
      calendarEvents,
      youtubeChannel,
    });

    // Save newly extracted memories automatically
    const savedMemoryItems = await addMemoriesBatch(
      result.newMemories.map((m) => ({
        content: m.content,
        category: m.category,
        source: "auto" as const,
      }))
    );

    // Handle Calendar event creation intent if requested
    let actionResult: ChatActionResult | null = null;
    if (result.calendarAction?.shouldCreate) {
      const evt = {
        title: result.calendarAction.title,
        startIso: result.calendarAction.startIso,
        endIso: result.calendarAction.endIso,
        description: result.calendarAction.description,
        timeZone: timezone,
      };

      if (!googleAuth) {
        actionResult = {
          type: "calendar_needs_auth",
          message:
            "Connect Google (and grant Calendar write access) to create this event.",
          event: evt,
          authUrl: "/api/auth/google?mode=write",
        };
      } else if (
        !hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/calendar.events"
        )
      ) {
        actionResult = {
          type: "calendar_needs_write",
          message:
            "Google is connected in read-only mode. Grant Calendar write access to add this meeting.",
          event: evt,
          authUrl: "/api/auth/google?mode=write",
        };
      } else {
        try {
          const created = await createGoogleCalendarEvent(
            googleAuth.accessToken,
            evt
          );
          actionResult = {
            type: "calendar_created",
            message: `Event "${created.summary}" locked into your Google Calendar, Boss.`,
            event: {
              ...evt,
              htmlLink: created.htmlLink,
            },
          };
        } catch (calErr) {
          actionResult = {
            type: "calendar_needs_write",
            message:
              calErr instanceof Error
                ? calErr.message
                : "Could not create calendar event.",
            event: evt,
            authUrl: "/api/auth/google?mode=write",
          };
        }
      }
    } else if (
      result.openUrl?.shouldOpen &&
      /^https?:\/\//i.test(result.openUrl.url.trim())
    ) {
      const safeUrl = result.openUrl.url.trim();
      const label = result.openUrl.label?.trim() || "Link";
      actionResult = {
        type: "open_url",
        message: `Launching ${label}`,
        url: safeUrl,
        label,
      };
    } else if (result.triggerMorningBrief) {
      actionResult = {
        type: "open_morning_brief",
        message: "Ready to run your Morning Brief.",
      };
    } else if (result.youtubeHint) {
      actionResult = {
        type: "youtube_hint",
        message: "Open Workspace for full YouTube stats, ideas & comment drafts.",
      };
    }

    return NextResponse.json({
      reply: result.reply,
      savedMemories: savedMemoryItems,
      // Also return raw extracted items in case server is Vercel stateless without KV
      extractedMemories: result.newMemories,
      actionResult,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Chat error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
