import { headers } from "next/headers";

export function getServerEnv() {
  return {
    aiProvider: (process.env.AI_PROVIDER?.trim().toLowerCase() || "auto") as
      | "auto"
      | "gemini"
      | "openai",
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
    geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    openaiApiKey: process.env.OPENAI_API_KEY?.trim() || "",
    openaiBaseUrl:
      process.env.OPENAI_BASE_URL?.trim().replace(/\/+$/, "") ||
      "https://api.openai.com/v1",
    openaiModel: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    elevenLabsApiKey: process.env.ELEVENLABS_API_KEY?.trim() || "",
    elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID?.trim() || "",
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
    appUrl: process.env.APP_URL?.trim() || "",
    sessionSecret: process.env.SESSION_SECRET?.trim() || "",
    redisUrl:
      process.env.UPSTASH_REDIS_REST_URL?.trim() ||
      process.env.KV_REST_API_URL?.trim() ||
      "",
    redisToken:
      process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
      process.env.KV_REST_API_TOKEN?.trim() ||
      "",
  };
}

export async function getBaseUrl(request?: Request): Promise<string> {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  if (request) {
    const url = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host");
    const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
    if (forwardedHost) {
      return `${forwardedProto}://${forwardedHost}`;
    }
    return url.origin;
  }

  try {
    const hdrs = await headers();
    const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
    const proto = hdrs.get("x-forwarded-proto") || "http";
    if (host) return `${proto}://${host}`;
  } catch {
    // Fallback when outside request context
  }

  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }

  return "http://localhost:3000";
}
