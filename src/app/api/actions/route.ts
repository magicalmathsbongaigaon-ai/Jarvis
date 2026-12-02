import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { executeApproved } from "@/lib/actions";
export async function POST(req: NextRequest) {
  try { await requireOwner(); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }
  try { const body = await req.json(); if (body?.approved !== true || typeof body.token !== "string" || body.token.length > 20000) return NextResponse.json({ error: "Explicit approval of this preview is required." }, { status: 400 }); return NextResponse.json(await executeApproved(body.token)); }
  catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Action failed." }, { status: 400 }); }
}
