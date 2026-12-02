export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || /[\\\r\n]/.test(value)) return "/workspace";
  try {
    const url = new URL(value, "https://jarvis.invalid");
    return url.origin === "https://jarvis.invalid" ? `${url.pathname}${url.search}${url.hash}` : "/workspace";
  } catch { return "/workspace"; }
}
