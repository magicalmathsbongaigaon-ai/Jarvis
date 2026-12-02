import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import {
  addMemory,
  getAllMemories,
  updateMemory,
} from "@/lib/memory-store";
import { proposeAction } from "@/lib/actions";
import type { MemoryCategory } from "@/lib/types";

export async function GET() {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  const memories = await getAllMemories();
  return NextResponse.json(
    { memories },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const body = (await req.json()) as {
      content?: string;
      category?: MemoryCategory;
      source?: "auto" | "manual" | "meeting";
    };
    const content = typeof body?.content === "string" ? body.content.trim() : "";
    if (!content) {
      return NextResponse.json(
        { error: "Memory content is required." },
        { status: 400 }
      );
    }

    const memory = await addMemory({
      content,
      category: body.category || "fact",
      source: body.source || "manual",
    });

    return NextResponse.json({ memory }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save memory" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const body = (await req.json()) as {
      id?: string;
      content?: string;
      category?: MemoryCategory;
    };
    if (!body.id) {
      return NextResponse.json(
        { error: "Memory id is required." },
        { status: 400 }
      );
    }
    const updated = await updateMemory(body.id, {
      content: body.content,
      category: body.category,
    });
    if (!updated) {
      return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    }
    return NextResponse.json({ memory: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update memory" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try { await requireOwner(false); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json(
        { error: "Memory id is required." },
        { status: 400 }
      );
    }
    const memory = (await getAllMemories()).find((item) => item.id === id);
    if (!memory) {
      return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    }
    return NextResponse.json({ approvalToken: await proposeAction({ kind: "memory-delete", args: { id, content: memory.content } }) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete memory" },
      { status: 500 }
    );
  }
}
