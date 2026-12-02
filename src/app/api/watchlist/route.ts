import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { getWatchlist, saveWatchlist } from "@/lib/memory-store";
import type { WatchlistItem } from "@/lib/types";

export async function GET() {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  const watchlist = await getWatchlist();
  return NextResponse.json(
    { watchlist },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PUT(req: NextRequest) {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const body = (await req.json()) as { watchlist?: WatchlistItem[] };
    if (!Array.isArray(body.watchlist)) {
      return NextResponse.json(
        { error: "watchlist array is required." },
        { status: 400 }
      );
    }
    const watchlist = await saveWatchlist(body.watchlist);
    return NextResponse.json({ watchlist });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save watchlist" },
      { status: 500 }
    );
  }
}
