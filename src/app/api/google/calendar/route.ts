import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { runJarvisChat } from "@/lib/gemini";
import { proposeAction } from "@/lib/actions";
import {
  fetchTodayCalendarEvents,
  fetchUpcomingCalendarEvents,
  findCalendarConflicts,
  suggestAvailableSlots,
} from "@/lib/google-apis";
import { getValidGoogleAccessToken, hasScope } from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  try {
    await requireOwner(false);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Access denied." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }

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

    const timeZone = req.nextUrl.searchParams.get("tz") || "Asia/Kolkata";
    const daysParam = Number(req.nextUrl.searchParams.get("days") || "1");
    const events =
      daysParam > 1
        ? await fetchUpcomingCalendarEvents(auth.accessToken, timeZone, daysParam)
        : await fetchTodayCalendarEvents(auth.accessToken, timeZone);

    const conflicts = findCalendarConflicts(events);
    const suggestedSlots = suggestAvailableSlots(events);

    return NextResponse.json({
      events,
      conflicts,
      suggestedSlots,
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
  try {
    await requireOwner(false);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Access denied." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }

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
      !hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events")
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

    return NextResponse.json({
      proposal: eventData,
      approvalToken: await proposeAction({ kind: "calendar", args: eventData }),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Calendar create failed" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireOwner(false);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Access denied." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }

  try {
    const auth = await getValidGoogleAccessToken();
    if (
      !auth ||
      !hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events")
    ) {
      return NextResponse.json(
        {
          error: "Grant Calendar write access before modifying events.",
          needsWriteScope: true,
          authUrl: "/api/auth/google?mode=write",
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      eventId?: string;
      title?: string;
      startIso?: string;
      endIso?: string;
      description?: string;
      timezone?: string;
    };

    if (!body.eventId || !body.title || !body.startIso || !body.endIso) {
      return NextResponse.json(
        { error: "eventId, title, startIso, and endIso are required." },
        { status: 400 }
      );
    }

    const proposal = {
      eventId: body.eventId.trim(),
      title: body.title.trim(),
      startIso: body.startIso.trim(),
      endIso: body.endIso.trim(),
      description: body.description?.trim(),
      timeZone: body.timezone || "Asia/Kolkata",
    };

    return NextResponse.json({
      proposal,
      approvalToken: await proposeAction({ kind: "calendar-update", args: proposal }),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Calendar update proposal failed" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireOwner(false);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Access denied." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }

  try {
    const auth = await getValidGoogleAccessToken();
    if (
      !auth ||
      !hasScope(auth.session, "https://www.googleapis.com/auth/calendar.events")
    ) {
      return NextResponse.json(
        {
          error: "Grant Calendar write access before cancelling events.",
          needsWriteScope: true,
          authUrl: "/api/auth/google?mode=write",
        },
        { status: 403 }
      );
    }

    const eventId = req.nextUrl.searchParams.get("eventId")?.trim() || "";
    const title = req.nextUrl.searchParams.get("title")?.trim() || "Calendar event";
    if (!eventId) {
      return NextResponse.json({ error: "eventId is required." }, { status: 400 });
    }

    return NextResponse.json({
      approvalToken: await proposeAction({
        kind: "calendar-cancel",
        args: { eventId, title },
      }),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Calendar cancel proposal failed" },
      { status: 400 }
    );
  }
}
