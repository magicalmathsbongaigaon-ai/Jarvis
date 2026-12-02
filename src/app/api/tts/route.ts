import { requireOwner, AccessError } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";

async function callElevenLabsStream(
  apiKey: string,
  voiceId: string,
  text: string
) {
  return fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      voiceId
    )}/stream?optimize_streaming_latency=3`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: text.slice(0, 2500),
        model_id: "eleven_flash_v2_5",
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.8,
          style: 0.35,
          use_speaker_boost: true,
        },
      }),
    }
  );
}

export async function POST(req: NextRequest) {
  try { await requireOwner(true); } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Access denied." }, { status: err instanceof AccessError ? err.status : 503 }); }

  try {
    const { elevenLabsApiKey, elevenLabsVoiceId } = getServerEnv();
    if (!elevenLabsApiKey || !elevenLabsVoiceId) {
      return NextResponse.json(
        {
          error:
            "ElevenLabs is not configured. Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in .env.local.",
          code: "ELEVENLABS_UNCONFIGURED",
        },
        { status: 503 }
      );
    }

    const body = (await req.json()) as { text?: string };
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 });
    }

    const upstream = await callElevenLabsStream(
      elevenLabsApiKey,
      elevenLabsVoiceId,
      text
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => "");
      return NextResponse.json(
        {
          error: `ElevenLabs TTS failed (${upstream.status}): ${
            errText || upstream.statusText
          }`,
        },
        { status: upstream.status || 502 }
      );
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
