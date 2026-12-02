import { NextRequest, NextResponse } from "next/server";
import { postYouTubeCommentReply } from "@/lib/google-apis";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";

export async function POST(req: NextRequest) {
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

    if (!body.approved) {
      return NextResponse.json(
        { error: "Explicit Boss approval is required before posting." },
        { status: 400 }
      );
    }

    if (!body.commentId || !body.replyText?.trim()) {
      return NextResponse.json(
        { error: "commentId and replyText are required." },
        { status: 400 }
      );
    }

    const posted = await postYouTubeCommentReply(
      auth.accessToken,
      body.commentId,
      body.replyText.trim()
    );

    return NextResponse.json({ ok: true, posted });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to post reply" },
      { status: 500 }
    );
  }
}
