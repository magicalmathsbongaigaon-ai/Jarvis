import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";
import {
  createGmailDraft,
  fetchInbox,
  fetchMailThread,
  GmailError,
  triageInbox,
  validateEmailDraft,
} from "@/lib/gmail";
import { summarizeMail } from "@/lib/gemini";
import { proposeAction } from "@/lib/actions";

function failure(err: unknown) {
  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : "Gmail unavailable.",
      ...(err instanceof GmailError
        ? { code: err.code, actionUrl: err.actionUrl }
        : {}),
    },
    {
      status:
        err instanceof AccessError || err instanceof GmailError ? err.status : 502,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

async function token(costly: boolean, requiredScope = "https://www.googleapis.com/auth/gmail.readonly") {
  await requireOwner(costly);
  const auth = await getValidGoogleAccessToken();
  if (!auth || !hasScope(auth.session, requiredScope)) {
    const isWrite = requiredScope !== "https://www.googleapis.com/auth/gmail.readonly";
    throw new GmailError(
      isWrite
        ? "Grant Gmail draft/send access in Workspace before sending or saving drafts."
        : "Connect Gmail and select read email access on the consent screen.",
      "gmail_consent_required",
      401,
      isWrite ? "/api/auth/google?mode=gmail_send" : "/api/auth/google?mode=gmail"
    );
  }
  return auth;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await token(false);
    const mode = req.nextUrl.searchParams.get("mode");
    if (mode === "triage") {
      const triage = await triageInbox(auth.accessToken, auth.session.email);
      return NextResponse.json(
        {
          triage,
          unansweredCount: triage.filter((m) => m.likelyUnanswered).length,
          importantCount: triage.filter((m) => m.important).length,
          canSend: hasScope(auth.session, "https://www.googleapis.com/auth/gmail.send"),
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      {
        messages: await fetchInbox(
          auth.accessToken,
          req.nextUrl.searchParams.get("q") || "in:inbox"
        ),
        canSend: hasScope(auth.session, "https://www.googleapis.com/auth/gmail.send"),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return failure(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "summarize" | "draft" | "propose_send";
      threadId?: string;
      to?: string;
      subject?: string;
      body?: string;
      inReplyTo?: string;
    };

    if (body.action === "draft") {
      const auth = await token(false, "https://www.googleapis.com/auth/gmail.compose");
      const draft = await createGmailDraft(auth.accessToken, {
        to: body.to || "",
        subject: body.subject || "",
        body: body.body || "",
        threadId: body.threadId,
        inReplyTo: body.inReplyTo,
      });
      return NextResponse.json(
        { draft, message: "Draft saved to your Gmail Drafts folder, Boss." },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.action === "propose_send") {
      await token(false, "https://www.googleapis.com/auth/gmail.send");
      const clean = validateEmailDraft({
        to: body.to || "",
        subject: body.subject || "",
        body: body.body || "",
        threadId: body.threadId,
        inReplyTo: body.inReplyTo,
      });
      const approvalToken = await proposeAction({
        kind: "gmail-send",
        args: clean,
      });
      return NextResponse.json(
        { approvalToken, emailDraft: clean },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const auth = await token(true);
    if (typeof body.threadId !== "string") {
      throw new Error("Choose an email thread.");
    }
    const messages = await fetchMailThread(auth.accessToken, body.threadId);
    return NextResponse.json(
      { summary: await summarizeMail(messages) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return failure(err);
  }
}
