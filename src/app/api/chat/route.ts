import { NextRequest, NextResponse } from "next/server";
import { runJarvisChat } from "@/lib/gemini";
import { resolveQuickCommand } from "@/lib/quick-commands";
import { providerFailure } from "@/lib/provider-errors";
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

interface ChatBody {
      message?: string;
      history?: Pick<ChatMessage, "role" | "content">[];
      memories?: MemoryItem[];
      clientNowIso?: string;
      timezone?: string;
      research?: boolean;
}

async function processChat(body: ChatBody, onReply?: (reply: string) => void) {

    const message = body.message!.trim();
    const clientMemories = Array.isArray(body.memories) ? body.memories : [];
    const finishQuick = async (quick: NonNullable<ReturnType<typeof resolveQuickCommand>>) => {
      onReply?.(quick.reply);
      const savedMemories = await addMemoriesBatch(quick.newMemories.map((memory) => ({ ...memory, source: "manual" as const }))).catch(() => []);
      return { reply: quick.reply, actionResult: quick.actionResult, extractedMemories: quick.newMemories, savedMemories };
    };
    const directCommand = resolveQuickCommand(message, clientMemories);
    if (directCommand && !directCommand.needsServerMemories) return finishQuick(directCommand);

    const timezone = body.timezone || "Asia/Kolkata";
    const clientNowIso = body.clientNowIso || new Date().toISOString();

    const lower = message.toLowerCase();
    const needsCalendar = /\b(calendar|meeting|schedule|aaj|kal|today|tomorrow|appointment|remind|event)\b|\u092e\u0940\u091f\u093f\u0902\u0917|\u0915\u0948\u0932\u0947\u0902\u0921\u0930|\u0906\u091c|\u0915\u0932|\u092f\u093e\u0926/.test(lower);
    const needsYouTube = /\b(youtube|channel|video|subscriber|comment)\b|\u092f\u0942\u091f\u094d\u092f\u0942\u092c|\u091a\u0948\u0928\u0932/.test(lower);
    // Refresh OAuth only for requests that actually use Google, in parallel
    // with loading memories. Ordinary conversation needs neither wait.
    const [serverMemories, googleAuth] = await Promise.all([
      getAllMemories().catch(() => clientMemories),
      needsCalendar || needsYouTube ? getValidGoogleAccessToken() : Promise.resolve(null),
    ]);
    const combinedMemories = mergeMemories(
      serverMemories,
      clientMemories
    );
    const savedCommand = resolveQuickCommand(message, combinedMemories);
    if (savedCommand) return finishQuick(savedCommand);

    // Lightly enrich with live Google data if user is connected & mentions schedule or YouTube
    let calendarEvents = undefined;
    let youtubeChannel = undefined;

    if (googleAuth) {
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
      onReply,
      research: body.research === true || /\b(latest|news|weather|current price|stock price|exchange rate|search the web|look up|live score)\b/i.test(message),
    });

    onReply?.(result.reply);

    // Save newly extracted memories automatically
    const savedMemoriesPromise = addMemoriesBatch(
      result.newMemories.map((m) => ({
        content: m.content,
        category: m.category,
        source: "auto" as const,
      }))
    ).catch(() => []); // Client receives extracted memories even if storage is unavailable.

    // Handle Calendar event creation intent if requested
    let actionResult: ChatActionResult | null = null;
    if (result.calendarAction?.shouldCreate) {
      // The model may recognize a scheduling request without an intent keyword.
      const calendarAuth = googleAuth || await getValidGoogleAccessToken();
      const evt = {
        title: result.calendarAction.title,
        startIso: result.calendarAction.startIso,
        endIso: result.calendarAction.endIso,
        description: result.calendarAction.description,
        timeZone: timezone,
      };

      if (!calendarAuth) {
        actionResult = {
          type: "calendar_needs_auth",
          message:
            "Connect Google (and grant Calendar write access) to create this event.",
          event: evt,
          authUrl: "/api/auth/google?mode=write",
        };
      } else if (
        !hasScope(
          calendarAuth.session,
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
            calendarAuth.accessToken,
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

    return {
      reply: result.reply,
      savedMemories: await savedMemoriesPromise,
      // Also return raw extracted items in case server is Vercel stateless without KV
      extractedMemories: result.newMemories,
      actionResult,
      sources: result.sources,
      searchSuggestions: result.searchSuggestions,
    };
}

export async function POST(req: NextRequest) {
  try {
    let body: ChatBody;
    try { body = await req.json() as ChatBody; } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    if (typeof body.message !== "string" || !body.message.trim()) {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }
    if (body.message.length > 12000) return NextResponse.json({ error: "Please keep each message under 12,000 characters." }, { status: 400 });
    body.history = Array.isArray(body.history) ? body.history.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-16).map((m) => ({ role: m.role, content: m.content.slice(0, 12000) })) : [];
    body.memories = Array.isArray(body.memories) ? body.memories.filter((m) => m && typeof m.content === "string" && typeof m.updatedAt === "string").slice(0, 200) : [];
    if (!req.headers.get("accept")?.includes("application/x-ndjson")) {
      return NextResponse.json(await processChat(body));
    }
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (event: unknown) => {
          if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        let sentReply = false;
        try {
          const data = await processChat(body, (reply) => {
            if (sentReply) return;
            sentReply = true;
            emit({ type: "reply", reply });
          });
          emit({ type: "complete", data });
        } catch (err) {
          const failure = providerFailure(err);
          emit({ type: "error", error: failure.message, retryable: failure.retryable });
        } finally {
          if (!cancelled) controller.close();
        }
      },
      cancel() { cancelled = true; },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    const failure = providerFailure(err);
    return NextResponse.json({ error: failure.message, retryable: failure.retryable }, { status: failure.status });
  }
}
