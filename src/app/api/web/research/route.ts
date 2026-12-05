import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { runWebResearch } from "@/lib/web-intel";
import { providerFailure } from "@/lib/provider-errors";

export async function POST(req: NextRequest) {
  try {
    await requireOwner(true);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Access denied." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      query?: string;
      urls?: string[];
      clientNowIso?: string;
    };
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (!query || query.length > 2000) {
      return NextResponse.json(
        { error: "Provide a research query up to 2000 characters." },
        { status: 400 }
      );
    }
    const urls = Array.isArray(body.urls)
      ? body.urls.filter((u): u is string => typeof u === "string").slice(0, 3)
      : [];

    const result = await runWebResearch({
      query,
      urls,
      clientNowIso: body.clientNowIso || new Date().toISOString(),
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const failure = providerFailure(err);
    return NextResponse.json(
      { error: failure.message },
      { status: failure.status }
    );
  }
}
