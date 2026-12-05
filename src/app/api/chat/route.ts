import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { runJarvisChat, summarizeInstagramInbox } from "@/lib/gemini";
import { readInstagramInbox, requireInstagram } from "@/lib/instagram";
import { prepareMarketingDraft } from "@/lib/marketing";
import { proposeAction } from "@/lib/actions";
import { fetchInbox } from "@/lib/gmail";
import { resolveQuickCommand } from "@/lib/quick-commands";
import { providerFailure } from "@/lib/provider-errors";
import {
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
  const finishQuick = async (
    quick: NonNullable<ReturnType<typeof resolveQuickCommand>>
  ) => {
    onReply?.(quick.reply);
    const savedMemories = await addMemoriesBatch(
      quick.newMemories.map((memory) => ({ ...memory, source: "manual" as const }))
    ).catch(() => []);
    return {
      reply: quick.reply,
      actionResult: quick.actionResult,
      extractedMemories: quick.newMemories,
      savedMemories,
    };
  };
  const directCommand = resolveQuickCommand(message, clientMemories);
  if (directCommand && !directCommand.needsServerMemories) {
    return finishQuick(directCommand);
  }

  if (
    /\b(dm|dms|direct messages)\b/i.test(message) ||
    (/\b(instagram|insta)\b/i.test(message) && /\b(inbox|messages)\b/i.test(message))
  ) {
    await requireOwner(true);
    let reply: string;
    try {
      const connection = await requireInstagram("instagram_business_manage_messages");
      reply = await summarizeInstagramInbox(
        await readInstagramInbox(),
        connection.accountId
      );
    } catch (err) {
      reply = `${err instanceof Error ? err.message : "Instagram DMs are unavailable."} Open Marketing to check the account connection, Boss.`;
    }
    onReply?.(reply);
    return { reply, actionResult: null, extractedMemories: [], savedMemories: [] };
  }

  if (
    /\b(instagram|insta|gamezone|game zone)\b/i.test(message) &&
    /\b(post|caption)\b/i.test(message) &&
    /\b(generate|create|draft|make|banao|bana do)\b/i.test(message)
  ) {
    await requireOwner(true);
    await prepareMarketingDraft(false, message.slice(0, 1500));
    const reply =
      "Your Instagram image and caption preview are ready in Marketing, Boss. Review them there and approve before anything is published.";
    onReply?.(reply);
    return { reply, actionResult: null, extractedMemories: [], savedMemories: [] };
  }

  const timezone = body.timezone || "Asia/Kolkata";
  const clientNowIso = body.clientNowIso || new Date().toISOString();
  const lower = message.toLowerCase();
  const needsMail = /\b(email|gmail|inbox|mail)\b/i.test(message);
  const needsCalendar =
    /\b(calendar|meeting|schedule|aaj|kal|today|tomorrow|appointment|remind|event)\b|\u092e\u0940\u091f\u093f\u0902\u0917|\u0915\u0948\u0932\u0947\u0902\u0921\u0930|\u0906\u091c|\u0915\u0932|\u092f\u093e\u0926/.test(
      lower
    );
  const needsYouTube =
    /\b(youtube|channel|video|subscriber|comment)\b|\u092f\u0942\u091f\u094d\u092f\u0942\u092c|\u091a\u0948\u0928\u0932/.test(
      lower
    );

  const [serverMemories, googleAuth] = await Promise.all([
    getAllMemories().catch(() => clientMemories),
    needsCalendar || needsYouTube || needsMail
      ? getValidGoogleAccessToken()
      : Promise.resolve(null),
  ]);
  const combinedMemories = mergeMemories(serverMemories, clientMemories);
  const savedCommand = resolveQuickCommand(message, combinedMemories);
  if (savedCommand) return finishQuick(savedCommand);

  await requireOwner(true);

  // Use the full multi-step AI brain orchestrator when available in Next.js runtime;
  // fall back cleanly to single-turn runJarvisChat inside minimal VM test sandboxes.
  let aiBrainMod: typeof import("@/lib/ai-brain") | null = null;
  try {
    aiBrainMod = await import("@/lib/ai-brain");
  } catch {
    aiBrainMod = null;
  }

  if (aiBrainMod) {
    let preferredProvider: "auto" | "gemini" | "openai" = "auto";
    try {
      const memMod = await import("@/lib/memory-store");
      if (typeof memMod.getUserPreferences === "function") {
        preferredProvider = (await memMod.getUserPreferences()).preferredProvider;
      }
    } catch {}

    const brainResult = await aiBrainMod.runAiBrain({
      message,
      history: Array.isArray(body.history) ? body.history : [],
      memories: combinedMemories,
      clientNowIso,
      timezone,
      research: body.research === true,
      preferredProvider,
      onReply,
    });

    const savedMemories = await addMemoriesBatch(
      brainResult.newMemories.map((m) => ({
        content: m.content,
        category: m.category,
        source: "auto" as const,
      }))
    ).catch(() => []);

    return {
      reply: brainResult.reply,
      savedMemories,
      extractedMemories: brainResult.newMemories,
      actionResult: brainResult.actionResult,
      sources: brainResult.sources,
      searchSuggestions: brainResult.searchSuggestions,
      confidence: brainResult.confidence,
      uncertaintyNote: brainResult.uncertaintyNote,
      toolsUsed: brainResult.toolsUsed,
    };
  }

  let calendarEvents = undefined;
  let youtubeChannel = undefined;
  let gmailMessages = undefined;
  if (needsMail) {
    if (
      !googleAuth ||
      !hasScope(googleAuth.session, "https://www.googleapis.com/auth/gmail.readonly")
    ) {
      return {
        reply:
          "Connect Gmail read-only access in Workspace first, Boss. I cannot read your inbox until you grant that permission.",
        savedMemories: [],
        extractedMemories: [],
        actionResult: {
          type: "calendar_needs_auth",
          message: "Connect Gmail read-only",
          authUrl: "/api/auth/google?mode=gmail",
        },
      };
    }
    gmailMessages = await fetchInbox(googleAuth.accessToken);
  }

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
        hasScope(googleAuth.session, "https://www.googleapis.com/auth/calendar.events"))
    ) {
      try {
        calendarEvents = await fetchTodayCalendarEvents(
          googleAuth.accessToken,
          timezone
        );
      } catch {}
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
      } catch {}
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
    gmailMessages,
    onReply: needsCalendar ? undefined : onReply,
    research:
      !needsMail &&
      (body.research === true ||
        /\b(latest|news|weather|current price|stock price|exchange rate|search the web|look up|live score)\b/i.test(
          message
        )),
  });

  if (result.reminderAction) {
    result.reply =
      "Here is your reminder preview, Boss. Check the time and approve it below.";
  } else if (result.calendarAction?.shouldCreate) {
    result.reply =
      "Here is your Calendar preview, Boss. Review the title and time below, then approve it to create the event.";
  }
  onReply?.(result.reply);

  const savedMemoriesPromise = addMemoriesBatch(
    result.newMemories.map((m) => ({
      content: m.content,
      category: m.category,
      source: "auto" as const,
    }))
  ).catch(() => []);

  let actionResult: ChatActionResult | null = null;
  if (result.reminderAction) {
    const { title, dueIso } = result.reminderAction;
    if (!title.trim() || title.length > 300 || Date.parse(dueIso) <= Date.now()) {
      throw new Error("Please choose a future reminder time.");
    }
    actionResult = {
      type: "reminder_proposal",
      message: `${title} · ${dueIso}`,
      approvalToken: await proposeAction({
        kind: "reminder",
        args: { title, due: dueIso },
      }),
    };
  } else if (result.calendarAction?.shouldCreate) {
    const calendarAuth = googleAuth || (await getValidGoogleAccessToken());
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
      !hasScope(calendarAuth.session, "https://www.googleapis.com/auth/calendar.events")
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
        actionResult = {
          type: "calendar_proposal",
          message: `Review “${evt.title}” before creating it.`,
          event: evt,
          approvalToken: await proposeAction({ kind: "calendar", args: evt }),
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
    extractedMemories: result.newMemories,
    actionResult,
    sources: result.sources,
    searchSuggestions: result.searchSuggestions,
  };
}

export async function POST(req: NextRequest) {
  try {
    await requireOwner(false);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Access denied." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }

  try {
    let body: ChatBody;
    try {
      body = (await req.json()) as ChatBody;
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    if (typeof body.message !== "string" || !body.message.trim()) {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }
    if (body.message.length > 12000) {
      return NextResponse.json(
        { error: "Please keep each message under 12,000 characters." },
        { status: 400 }
      );
    }
    body.history = Array.isArray(body.history)
      ? body.history
          .filter(
            (m) =>
              m &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string"
          )
          .slice(-16)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 12000) }))
      : [];
    body.memories = Array.isArray(body.memories)
      ? body.memories
          .filter(
            (m) => m && typeof m.content === "string" && typeof m.updatedAt === "string"
          )
          .slice(0, 200)
      : [];

    if (!req.headers.get("accept")?.includes("application/x-ndjson")) {
      return NextResponse.json(await processChat(body));
    }

    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (event: unknown) => {
          if (!cancelled) {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          }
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
          emit({
            type: "error",
            error: failure.message,
            retryable: failure.retryable,
          });
        } finally {
          if (!cancelled) controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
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
    return NextResponse.json(
      { error: failure.message, retryable: failure.retryable },
      { status: failure.status }
    );
  }
}
