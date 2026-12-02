import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { verifyYouTubeComment } from "@/lib/google-apis";
import { proposeAction } from "@/lib/actions";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";

export async function POST(req: NextRequest) {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const auth = await getValidGoogleAccessToken();
    if (!auth) {
      return NextResponse.json(
        {
          error: "Google account not connected.",
          needsAuth: true,
          authUrl: "/api/auth/google?mode=write",
        },
        { status: 401 }
      );
    }

    if (
      !hasScope(
        auth.session,
        "https://www.googleapis.com/auth/youtube.force-ssl"
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Read-only mode active. Grant YouTube reply access before posting.",
          needsWriteScope: true,
          authUrl: "/api/auth/google?mode=write",
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      commentId?: string;
      replyText?: string;
      approved?: boolean;
    };

    if (body.approved !== true) {
      return NextResponse.json(
        { error: "Explicit Boss approval is required before posting." },
        { status: 400 }
      );
    }

    if (typeof body.commentId !== "string" || typeof body.replyText !== "string" || !body.replyText.trim() || body.replyText.length > 10000) {
      return NextResponse.json(
        { error: "commentId and replyText are required." },
        { status: 400 }
      );
    }

    const original = await verifyYouTubeComment(auth.accessToken, body.commentId);
    return NextResponse.json({ approvalToken: await proposeAction({ kind: "youtube", args: { commentId: original.id, text: body.replyText.trim() } }), originalComment: original.snippet?.textOriginal });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to post reply" },
      { status: 500 }
    );
  }
}
