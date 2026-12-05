import { GoogleGenAI } from "@google/genai";
import { getServerEnv } from "./env";

export type ProviderName = "gemini" | "openai";

export interface ProviderMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiProviderStatus {
  active: ProviderName | "none";
  configured: ProviderName[];
  model: string;
}

export function getAiProviderStatus(
  preferred: "auto" | "gemini" | "openai" = "auto"
): AiProviderStatus {
  const env = getServerEnv();
  const configured: ProviderName[] = [];
  if (env.geminiApiKey) configured.push("gemini");
  if (env.openaiApiKey) configured.push("openai");

  let active: ProviderName | "none" = "none";
  if (preferred === "openai" && env.openaiApiKey) active = "openai";
  else if (preferred === "gemini" && env.geminiApiKey) active = "gemini";
  else if (env.aiProvider === "openai" && env.openaiApiKey) active = "openai";
  else if (env.aiProvider === "gemini" && env.geminiApiKey) active = "gemini";
  else if (env.geminiApiKey) active = "gemini";
  else if (env.openaiApiKey) active = "openai";

  const model =
    active === "openai"
      ? env.openaiModel
      : active === "gemini"
        ? env.geminiModel
        : "unconfigured";

  return { active, configured, model };
}

async function callOpenAiCompatible(params: {
  systemInstruction: string;
  messages: ProviderMessage[];
  temperature?: number;
  jsonMode?: boolean;
}): Promise<string> {
  const env = getServerEnv();
  if (!env.openaiApiKey) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }
  const response = await fetch(`${env.openaiBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.openaiModel,
      temperature: params.temperature ?? 0.4,
      ...(params.jsonMode ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: params.systemInstruction },
        ...params.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      ],
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `OpenAI-compatible provider error (${response.status}): ${errText.slice(0, 200)}`
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() || "";
}

async function callGemini(params: {
  systemInstruction: string;
  messages: ProviderMessage[];
  temperature?: number;
  jsonMode?: boolean;
  useSearch?: boolean;
}): Promise<{
  text: string;
  sources: Array<{ title: string; uri: string }>;
  searchSuggestions?: string;
}> {
  const env = getServerEnv();
  if (!env.geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const ai = new GoogleGenAI({
    apiKey: env.geminiApiKey,
    httpOptions: {
      timeout: 22_000,
      retryOptions: {
        attempts: 3,
        initialDelay: 0.6,
        maxDelay: 2,
        expBase: 2,
        jitter: 0.3,
        httpStatusCodes: [408, 500, 502, 503, 504],
      },
    },
  });

  const request: Parameters<GoogleGenAI["models"]["generateContent"]>[0] = {
    model: env.geminiModel,
    contents: params.messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    config: {
      systemInstruction: params.systemInstruction,
      temperature: params.temperature ?? 0.4,
      ...(params.jsonMode && !params.useSearch
        ? { responseMimeType: "application/json" }
        : {}),
      ...(params.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
    },
  };

  let response;
  try {
    response = await ai.models.generateContent(request);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      request.model !== "gemini-3.5-flash-lite" &&
      /404|NOT_FOUND|no longer available/.test(msg)
    ) {
      response = await ai.models.generateContent({
        ...request,
        model: "gemini-3.5-flash-lite",
      });
    } else {
      throw err;
    }
  }

  const grounding = response.candidates?.[0]?.groundingMetadata;
  const sources = (grounding?.groundingChunks || [])
    .flatMap((chunk) => {
      try {
        const uri = chunk.web?.uri;
        if (!uri || !/^https:\/\//i.test(uri)) return [];
        return [{ title: chunk.web?.title || new URL(uri).hostname, uri }];
      } catch {
        return [];
      }
    })
    .filter((item, idx, all) => all.findIndex((other) => other.uri === item.uri) === idx);

  return {
    text: response.text?.trim() || "",
    sources,
    searchSuggestions: grounding?.searchEntryPoint?.renderedContent,
  };
}

export async function generateCompletion(params: {
  systemInstruction: string;
  messages: ProviderMessage[];
  temperature?: number;
  jsonMode?: boolean;
  useSearch?: boolean;
  preferredProvider?: "auto" | "gemini" | "openai";
}): Promise<{
  text: string;
  provider: ProviderName;
  sources: Array<{ title: string; uri: string }>;
  searchSuggestions?: string;
}> {
  const status = getAiProviderStatus(params.preferredProvider);
  if (status.active === "none") {
    throw new Error(
      "No AI provider key configured. Add GEMINI_API_KEY or OPENAI_API_KEY in environment variables."
    );
  }

  if (params.useSearch && status.configured.includes("gemini")) {
    const res = await callGemini(params);
    return { ...res, provider: "gemini" };
  }

  if (status.active === "openai") {
    try {
      const text = await callOpenAiCompatible(params);
      return { text, provider: "openai", sources: [] };
    } catch (err) {
      if (status.configured.includes("gemini")) {
        const res = await callGemini(params);
        return { ...res, provider: "gemini" };
      }
      throw err;
    }
  }

  try {
    const res = await callGemini(params);
    return { ...res, provider: "gemini" };
  } catch (err) {
    if (status.configured.includes("openai") && !params.useSearch) {
      const text = await callOpenAiCompatible(params);
      return { text, provider: "openai", sources: [] };
    }
    throw err;
  }
}

export async function generateJsonCompletion<T>(params: {
  systemInstruction: string;
  messages: ProviderMessage[];
  temperature?: number;
  preferredProvider?: "auto" | "gemini" | "openai";
}): Promise<{ data: T; provider: ProviderName }> {
  const result = await generateCompletion({
    ...params,
    jsonMode: true,
  });
  const cleaned = result.text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return {
    data: JSON.parse(cleaned || "{}") as T,
    provider: result.provider,
  };
}
