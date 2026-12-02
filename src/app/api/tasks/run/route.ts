import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prepareDailyBrief } from "@/lib/tasks";
import { runScheduled } from "@/lib/scheduler";
export const maxDuration = 300;
export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : ""; const actual = req.headers.get("authorization") || "";
  if (!expected || Buffer.byteLength(expected) !== Buffer.byteLength(actual) || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) return NextResponse.json({ error: "Unauthorized scheduler." }, { status: 401 });
  try { const result = await runScheduled("brief", (email) => prepareDailyBrief(email)); return NextResponse.json(result, { status: result.failed ? 503 : 200 }); } catch { return NextResponse.json({ error: "Briefing failed. Check Tasks for details." }, { status: 503 }); }
}
