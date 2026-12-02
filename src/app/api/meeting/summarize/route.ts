import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { summarizeMeetingTranscript } from "@/lib/gemini";
import {
  addMemoriesBatch,
  getAllMemories,
  mergeMemories,
} from "@/lib/memory-store";
import type { MemoryItem } from "@/lib/types";

export async function POST(req: NextRequest) {
  try { await requireOwner(true); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const body = (await req.json()) as {
      transcript?: string;
      memories?: MemoryItem[];
      clientNowIso?: string;
    };

    const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : "";
    if (!transcript || transcript.length < 15 || transcript.length > 80000) {
      return NextResponse.json(
        {
          error:
            "Meeting transcript is too short. Record or paste at least a couple of sentences.",
        },
        { status: 400 }
      );
    }

    const serverMemories = await getAllMemories();
    const memories = mergeMemories(
      serverMemories,
      Array.isArray(body.memories) ? body.memories : []
    );

    const result = await summarizeMeetingTranscript({
      transcript,
      memories,
      clientNowIso: body.clientNowIso || new Date().toISOString(),
    });

    const memoriesToSave: Array<{
      content: string;
      category: "meeting" | "task";
      source: "meeting";
    }> = [
      {
        content: `Meeting "${result.title}": ${result.summary}${
          result.keyPoints?.length
            ? ` Key points: ${result.keyPoints.join("; ")}`
            : ""
        }`,
        category: "meeting",
        source: "meeting",
      },
      ...(result.actionItems || []).map((item) => ({
        content: `Action Item (${result.title}): ${item.task}${
          item.owner ? ` [Owner: ${item.owner}]` : ""
        }${item.due ? ` [Due: ${item.due}]` : ""}`,
        category: "task" as const,
        source: "meeting" as const,
      })),
    ];

    const savedMemories = await addMemoriesBatch(memoriesToSave);

    return NextResponse.json({
      ...result,
      savedMemories,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to summarize meeting",
      },
      { status: 500 }
    );
  }
}
