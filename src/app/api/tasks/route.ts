import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { registerSchedule } from "@/lib/scheduler";
import { readTasks, emptyTasks, prepareDailyBrief } from "@/lib/tasks";
import { atomicDocument, cloudStorageConfigured } from "@/lib/durable-store";
import { proposeAction } from "@/lib/actions";
import { enableBackgroundGoogle } from "@/lib/google-auth";
export async function GET() {
  try { const user = await requireOwner(); return NextResponse.json({ ...await readTasks(user.email!.toLowerCase()), cloud: cloudStorageConfigured(), scheduler: Boolean(process.env.CRON_SECRET) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Tasks unavailable." }, { status: err instanceof AccessError ? err.status : 503 }); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requireOwner(), email = user.email!.toLowerCase(); const body = await req.json();
    if (body.action === "brief") {
      if (typeof body.enabled !== "boolean") throw new Error("Choose whether to enable daily briefings.");
      if (body.enabled) await enableBackgroundGoogle();
      await atomicDocument("tasks", emptyTasks, (state) => { state.dailyBrief = body.enabled; }, email);
      try { await registerSchedule(email, "brief", body.enabled); } catch (err) { await atomicDocument("tasks", emptyTasks, (state) => { state.dailyBrief = false; }, email); throw err; }
      return NextResponse.json({ ok: true });
    }
    if (body.action === "prepare") { await requireOwner(true); return NextResponse.json(await prepareDailyBrief(email, true)); }
    if (body.action === "done") { await atomicDocument("tasks", emptyTasks, (state) => { const reminder = state.reminders.find((r) => r.id === body.id); if (reminder) reminder.done = true; }, email); return NextResponse.json({ ok: true }); }
    if (body.action === "reminder") {
      if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 300 || typeof body.due !== "string" || !Number.isFinite(Date.parse(body.due)) || Date.parse(body.due) <= Date.now()) throw new Error("Give a title and a future reminder time.");
      const due = new Date(body.due).toISOString(); return NextResponse.json({ title: body.title.trim(), due, approvalToken: await proposeAction({ kind: "reminder", args: { title: body.title.trim(), due } }) });
    }
    throw new Error("Unsupported task action.");
  } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Task failed." }, { status: err instanceof AccessError ? err.status : 400 }); }
}
