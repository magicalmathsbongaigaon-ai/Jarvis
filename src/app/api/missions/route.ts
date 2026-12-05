import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { controlMission, createMission, listMissions, runMission } from "@/lib/missions";

export const maxDuration = 120;

export async function GET() {
  try {
    const user = await requireOwner(false);
    const missions = await listMissions(user.email!.toLowerCase());
    return NextResponse.json({ missions }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Missions unavailable." },
      { status: err instanceof AccessError ? err.status : 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireOwner(true);
    const email = user.email!.toLowerCase();
    const body = (await req.json()) as {
      goal?: string;
      timezone?: string;
      autoStart?: boolean;
    };
    const goal = typeof body?.goal === "string" ? body.goal.trim() : "";
    if (!goal || goal.length > 2000) {
      return NextResponse.json(
        { error: "Provide a mission goal between 1 and 2000 characters." },
        { status: 400 }
      );
    }
    const tz = body.timezone || "Asia/Kolkata";
    const created = await createMission(email, goal, tz);
    const mission =
      body.autoStart === false
        ? created
        : await runMission(email, created.id, tz);
    return NextResponse.json({ mission }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create mission." },
      { status: err instanceof AccessError ? err.status : 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireOwner(false);
    const email = user.email!.toLowerCase();
    const body = (await req.json()) as {
      id?: string;
      action?: "pause" | "resume" | "cancel" | "approve_step" | "delete";
      timezone?: string;
    };
    if (!body?.id || !body?.action) {
      return NextResponse.json(
        { error: "Mission id and action are required." },
        { status: 400 }
      );
    }
    if (body.action === "resume" || body.action === "approve_step") {
      await requireOwner(true);
    }
    const result = await controlMission(
      email,
      body.id,
      body.action,
      body.timezone || "Asia/Kolkata"
    );
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Mission update failed." },
      { status: err instanceof AccessError ? err.status : 400 }
    );
  }
}
