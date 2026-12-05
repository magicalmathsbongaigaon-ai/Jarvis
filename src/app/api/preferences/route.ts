import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import {
  getMemoryStats,
  getUserPreferences,
  saveUserPreferences,
} from "@/lib/memory-store";
import { getAiProviderStatus } from "@/lib/ai-provider";

export async function GET() {
  try {
    await requireOwner(false);
    const [preferences, memoryStats] = await Promise.all([
      getUserPreferences(),
      getMemoryStats(),
    ]);
    return NextResponse.json(
      {
        preferences,
        memoryStats,
        aiProviders: getAiProviderStatus(preferences.preferredProvider),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preferences unavailable." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireOwner(false);
    const body = await req.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid preferences payload." }, { status: 400 });
    }
    const saved = await saveUserPreferences(body);
    return NextResponse.json(
      {
        preferences: saved,
        aiProviders: getAiProviderStatus(saved.preferredProvider),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save preferences." },
      { status: err instanceof AccessError ? err.status : 400 }
    );
  }
}
