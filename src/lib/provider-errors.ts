export function providerFailure(error: unknown) {
  const record = error && typeof error === "object" ? error as { status?: unknown; code?: unknown; message?: unknown } : {};
  const text = String(record.message || error || "");
  const status = Number(record.status || record.code);
  if ([500, 502, 503, 504, 408].includes(status) || /\b503\b|UNAVAILABLE|high demand|Service Unavailable/i.test(text)) {
    return { status: 503, retryable: true, message: "AI service is temporarily busy. Please try again shortly. Saved website commands still work." };
  }
  if (status === 429 || /\b429\b|RESOURCE_EXHAUSTED/i.test(text)) {
    return { status: 429, retryable: false, message: "AI usage limit reached. Please try again later. Saved website commands still work." };
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED|GEMINI_API_KEY/i.test(text)) {
    return { status: 502, retryable: false, message: "AI service credentials need attention. Saved website commands still work." };
  }
  return { status: 500, retryable: false, message: "Jarvis could not complete that request. Please try again." };
}
