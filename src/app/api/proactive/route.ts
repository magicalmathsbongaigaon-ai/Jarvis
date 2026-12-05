import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { collectProactiveDigest } from "@/lib/proactive";

export async function GET(req: NextRequest) {
  try {
    const user = await requireOwner(false);
    const tz = req.nextUrl.searchParams.get("tz") || "Asia/Kolkata";
    const digest = await collectProactiveDigest(user.email!.toLowerCase(), tz);
    return NextResponse.json(digest, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Proactive digest unavailable." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }
}
