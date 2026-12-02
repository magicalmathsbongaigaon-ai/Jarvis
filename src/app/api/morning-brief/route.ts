import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { generateGroundedMorningBrief } from "@/lib/gemini";
import {
  fetchTodayCalendarEvents,
  fetchYouTubeDashboard,
} from "@/lib/google-apis";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";
import {
  getAllMemories,
  getWatchlist,
  mergeMemories,
} from "@/lib/memory-store";
import type {
  CalendarEventItem,
  MemoryItem,
  MorningBriefData,
  WatchlistItem,
  YouTubeChannelStats,
} from "@/lib/types";

export async function POST(req: NextRequest) {
  try { await requireOwner(true); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      memories?: MemoryItem[];
      watchlist?: WatchlistItem[];
      clientNowIso?: string;
      timezone?: string;
    };

    const timezone = body.timezone || "Asia/Kolkata";
    const clientNowIso = body.clientNowIso || new Date().toISOString();

    const [serverMemories, serverWatchlist, googleAuth] = await Promise.all([
      getAllMemories(),
      getWatchlist(),
      getValidGoogleAccessToken(),
    ]);

    const memories = mergeMemories(
      serverMemories,
      Array.isArray(body.memories) ? body.memories : []
    );
    const watchlist =
      Array.isArray(body.watchlist) && body.watchlist.length
        ? body.watchlist
        : serverWatchlist;

    let events: CalendarEventItem[] = [];
    let channel: YouTubeChannelStats | null = null;

    if (googleAuth) {
      if (
        hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/calendar.readonly"
        ) ||
        hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/calendar.events"
        )
      ) {
        try {
          events = await fetchTodayCalendarEvents(
            googleAuth.accessToken,
            timezone
          );
        } catch {
          // Non-fatal
        }
      }

      if (
        hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/youtube.readonly"
        ) ||
        hasScope(
          googleAuth.session,
          "https://www.googleapis.com/auth/youtube.force-ssl"
        )
      ) {
        try {
          const yt = await fetchYouTubeDashboard(googleAuth.accessToken);
          channel = yt.channel;
        } catch {
          // Non-fatal
        }
      }
    }

    const brief = await generateGroundedMorningBrief({
      watchlist,
      events,
      channel,
      memories,
      clientNowIso,
      timezone,
    });

    const response: MorningBriefData = {
      generatedAt: new Date().toISOString(),
      ...brief,
      events,
      channel,
    };

    return NextResponse.json(response);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate Morning Brief",
      },
      { status: 500 }
    );
  }
}
