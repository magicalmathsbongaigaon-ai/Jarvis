"use client";

import type { ChatMessage, MemoryItem, WatchlistItem } from "./types";

const MEMORIES_KEY = "jarvis_memories_v1";
const WATCHLIST_KEY = "jarvis_watchlist_v1";
const CHAT_KEY = "jarvis_chat_history_v1";
let storageIdentity = "guest";
let legacyMigrationAllowed = false;
export function setStorageIdentity(email?: string, allowLegacyMigration = false) { storageIdentity = email?.trim().toLowerCase() || "guest"; legacyMigrationAllowed = allowLegacyMigration; }
function scoped(key: string) { return `${key}:${encodeURIComponent(storageIdentity)}`; }
function readScoped(key: string) { const existing = localStorage.getItem(scoped(key)); if (existing !== null || storageIdentity === "guest" || !legacyMigrationAllowed) return existing; const legacy = localStorage.getItem(key); if (legacy) { localStorage.setItem(scoped(key), legacy); localStorage.removeItem(key); } return legacy; }
export function loadDeletedMemoryIds(): string[] { try { const data = JSON.parse(localStorage.getItem(scoped("jarvis-deleted")) || "[]"); return Array.isArray(data) ? data.filter((id) => typeof id === "string") : []; } catch { return []; } }
export function markMemoryDeleted(id: string) { try { localStorage.setItem(scoped("jarvis-deleted"), JSON.stringify([...new Set([...loadDeletedMemoryIds(), id])])); } catch {} }
export async function syncLocalMemories() {
  const response = await fetch("/api/memories/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memories: loadLocalMemories(), deletedIds: loadDeletedMemoryIds() }) });
  if (!response.ok) throw new Error("Cloud memory sync could not finish."); const data = await response.json() as { memories: MemoryItem[] }; saveLocalMemories(data.memories); return data.memories;
}

export const DEFAULT_CLIENT_WATCHLIST: WatchlistItem[] = [
  { symbol: "RELIANCE.NS", name: "Reliance Industries" },
  { symbol: "TCS.NS", name: "Tata Consultancy Services" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank" },
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "AAPL", name: "Apple" },
];

export function loadLocalMemories(): MemoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = readScoped(MEMORIES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m): m is MemoryItem => Boolean(m && typeof m.id === "string" && typeof m.content === "string" && typeof m.updatedAt === "string")) : [];
  } catch {
    return [];
  }
}

export function saveLocalMemories(items: MemoryItem[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(scoped(MEMORIES_KEY), JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
}

export function mergeClientMemories(
  a: MemoryItem[],
  b: MemoryItem[]
): MemoryItem[] {
  const map = new Map<string, MemoryItem>();
  for (const item of [...a, ...b]) {
    const key = item.id;
    const prev = map.get(key);
    if (!prev || item.updatedAt > prev.updatedAt) {
      map.set(key, item);
    }
  }
  return Array.from(map.values()).sort((x, y) =>
    y.updatedAt.localeCompare(x.updatedAt)
  );
}

export function loadLocalWatchlist(): WatchlistItem[] {
  if (typeof window === "undefined") return DEFAULT_CLIENT_WATCHLIST;
  try {
    const raw = readScoped(WATCHLIST_KEY);
    const data = raw ? JSON.parse(raw) : [];
    const parsed = Array.isArray(data) ? data.filter((w): w is WatchlistItem => Boolean(w && typeof w.symbol === "string" && typeof w.name === "string")) : [];
    return parsed.length ? parsed : DEFAULT_CLIENT_WATCHLIST;
  } catch {
    return DEFAULT_CLIENT_WATCHLIST;
  }
}

export function saveLocalWatchlist(items: WatchlistItem[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(scoped(WATCHLIST_KEY), JSON.stringify(items));
  } catch {
    // Ignore
  }
}

export function loadLocalChat(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = readScoped(CHAT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m): m is ChatMessage => Boolean(m && typeof m.id === "string" && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"))).map((m) => ({ ...m, sources: Array.isArray(m.sources) ? m.sources.filter((s: { title?: unknown; uri?: unknown } | null) => s && typeof s.title === "string" && typeof s.uri === "string") : undefined, searchSuggestions: typeof m.searchSuggestions === "string" ? m.searchSuggestions : undefined, memoriesSaved: Array.isArray(m.memoriesSaved) ? m.memoriesSaved.filter((v: unknown) => typeof v === "string") : undefined })) : [];
  } catch {
    return [];
  }
}

export function saveLocalChat(messages: ChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(scoped(CHAT_KEY), JSON.stringify(messages.slice(-60)));
  } catch {
    // Ignore
  }
}
