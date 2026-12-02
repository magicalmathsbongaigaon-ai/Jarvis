import { NextRequest, NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { syncMemories } from "@/lib/memory-store";
export async function POST(req: NextRequest) { try { await requireOwner(); const body = await req.json(); if (!Array.isArray(body.memories) || body.memories.length > 1000) throw new Error("Invalid memory sync request."); return NextResponse.json(await syncMemories(body.memories, Array.isArray(body.deletedIds) ? body.deletedIds : [])); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Sync failed." }, { status: err instanceof AccessError ? err.status : 400 }); } }
