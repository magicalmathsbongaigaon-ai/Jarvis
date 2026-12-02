import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { generateYouTubeInsights } from "@/lib/gemini";
import { fetchYouTubeDashboard } from "@/lib/google-apis";
import { getValidGoogleAccessToken } from "@/lib/google-auth";
import { getAllMemories, mergeMemories } from "@/lib/memory-store";
import type { MemoryItem } from "@/lib/types";

export async function POST(req: NextRequest) {
  try { await requireOwner(true); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const auth = await getValidGoogleAccessToken();
    if (!auth) {
      return NextResponse.json(
        { error: "Google account not connected." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      memories?: MemoryItem[];
    };

    const dashboard = await fetchYouTubeDashboard(auth.accessToken);
    if (!dashboard.channel) {
      return NextResponse.json(
        { error: "No YouTube channel found for this Google account." },
        { status: 404 }
      );
    }

    const serverMemories = await getAllMemories();
    const memories = mergeMemories(
      serverMemories,
      Array.isArray(body.memories) ? body.memories : []
    );

    const insights = await generateYouTubeInsights({
      channel: dashboard.channel,
      videos: dashboard.videos,
      comments: dashboard.comments,
      memories,
    });

    return NextResponse.json(insights);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate YouTube insights",
      },
      { status: 500 }
    );
  }
}
