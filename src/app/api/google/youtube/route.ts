import { requireOwner, AccessError } from "@/lib/access";
import { NextResponse } from "next/server";
import { fetchYouTubeDashboard } from "@/lib/google-apis";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";

export async function GET() {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const auth = await getValidGoogleAccessToken();
    if (!auth) {
      return NextResponse.json(
        { error: "Google account not connected.", needsAuth: true },
        { status: 401 }
      );
    }

    const canRead =
      hasScope(
        auth.session,
        "https://www.googleapis.com/auth/youtube.readonly"
      ) ||
      hasScope(
        auth.session,
        "https://www.googleapis.com/auth/youtube.force-ssl"
      );

    if (!canRead) {
      return NextResponse.json(
        { error: "YouTube read scope not granted.", needsAuth: true },
        { status: 403 }
      );
    }

    const dashboard = await fetchYouTubeDashboard(auth.accessToken);
    return NextResponse.json({
      ...dashboard,
      hasWriteScope: hasScope(
        auth.session,
        "https://www.googleapis.com/auth/youtube.force-ssl"
      ),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "YouTube fetch failed" },
      { status: 500 }
    );
  }
}
