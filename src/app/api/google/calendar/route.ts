import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { runJarvisChat } from "@/lib/gemini";
import { proposeAction } from "@/lib/actions";
import {
  fetchTodayCalendarEvents,
} from "@/lib/google-apis";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";

export async function GET(req: NextRequest) {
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
        "https://www.googleapis.com/auth/calendar.readonly"
      ) ||
      hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events");

    if (!canRead) {
      return NextResponse.json(
        { error: "Calendar read scope not granted.", needsAuth: true },
        { status: 403 }
      );
    }

    const timeZone =
      req.nextUrl.searchParams.get("tz") || "Asia/Kolkata";
    const events = await fetchTodayCalendarEvents(auth.accessToken, timeZone);

    return NextResponse.json({
      events,
      hasWriteScope: hasScope(
        auth.session,
        "https://www.googleapis.com/auth/calendar.events"
      ),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Calendar fetch failed" },
      { status: 500 }
    );
  }
}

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
        "https://www.googleapis.com/auth/calendar.events"
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Read-only mode active. Grant Calendar write access to create events.",
          needsWriteScope: true,
          authUrl: "/api/auth/google?mode=write",
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      title?: string;
      startIso?: string;
      endIso?: string;
      description?: string;
      prompt?: string;
      timezone?: string;
      clientNowIso?: string;
    };

    const timeZone = body.timezone || "Asia/Kolkata";
    let eventData = {
      title: body.title?.trim() || "",
      startIso: body.startIso?.trim() || "",
      endIso: body.endIso?.trim() || "",
      description: body.description?.trim(),
      timeZone,
    };

    if (body.prompt && (!eventData.title || !eventData.startIso)) {
      const parsed = await runJarvisChat({
        message: `Schedule this calendar event and extract exact timestamps: ${body.prompt}`,
        history: [],
        memories: [],
        clientNowIso: body.clientNowIso || new Date().toISOString(),
        timezone: timeZone,
      });

      if (!parsed.calendarAction?.shouldCreate) {
        return NextResponse.json(
          {
            error:
              "Could not understand the event date/time. Try e.g. 'meeting kal 4 baje set karo'.",
          },
          { status: 400 }
        );
      }

      eventData = {
        title: parsed.calendarAction.title,
        startIso: parsed.calendarAction.startIso,
        endIso: parsed.calendarAction.endIso,
        description: parsed.calendarAction.description,
        timeZone,
      };
    }

    if (!eventData.title || !eventData.startIso || !eventData.endIso) {
      return NextResponse.json(
        { error: "title, startIso, and endIso are required." },
        { status: 400 }
      );
    }

    return NextResponse.json({ proposal: eventData, approvalToken: await proposeAction({ kind: "calendar", args: eventData }) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Calendar create failed" },
      { status: 500 }
    );
  }
}
