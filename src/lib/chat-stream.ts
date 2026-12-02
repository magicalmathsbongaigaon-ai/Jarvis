/** Read only a complete JSON string; never expose partial escapes or metadata. */
export function readStreamedReply(json: string): string | null {
  const match = /^\s*\{\s*"reply"\s*:\s*("(?:[^"\\]|\\[\s\S])*")/.exec(json);
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as string;
  } catch {
    return null;
  }
}

export async function readChatResponse<T>(
  response: Response,
  onReply: (reply: string) => void
): Promise<T> {
  if (!response.ok || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Jarvis could not respond.");
    return data as T;
  }
  if (!response.body) throw new Error("Response stream is unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed: T | undefined;
  const consume = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === "error") throw new Error(event.error || "Connection interrupted.");
    if (event.type === "reply") onReply(event.reply);
    if (event.type === "complete") completed = event.data as T;
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        consume(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
      }
      if (done) break;
    }
    consume(buffer);
    if (completed === undefined) throw new Error("Response interrupted. Please try again.");
    return completed;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
