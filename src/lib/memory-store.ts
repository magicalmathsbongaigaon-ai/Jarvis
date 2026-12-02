import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { getServerEnv } from "./env";
import { readGoogleSession } from "./google-auth";
import type { MemoryCategory, MemoryItem, WatchlistItem } from "./types";

interface JarvisDataStore {
  memories: MemoryItem[];
  watchlist: WatchlistItem[];
}

const DEFAULT_WATCHLIST: WatchlistItem[] = [
  { symbol: "RELIANCE.NS", name: "Reliance Industries" },
  { symbol: "TCS.NS", name: "Tata Consultancy Services" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank" },
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "AAPL", name: "Apple" },
];

const LOCAL_DATA_PATH = path.join(process.cwd(), ".jarvis-data.json");
async function redisKey(): Promise<string | null> {
  const session = await readGoogleSession();
  if (!session?.email) return null;
  return `jarvis:personal_store:v2:${crypto.createHash("sha256").update(session.email.toLowerCase()).digest("hex")}`;
}

function isVercelReadOnlyEnv(): boolean {
  return Boolean(process.env.VERCEL);
}

export function hasServerMemoryPersistence(): boolean {
  const { redisUrl, redisToken } = getServerEnv();
  return Boolean((redisUrl && redisToken) || !isVercelReadOnlyEnv());
}

async function readFromRedis(): Promise<JarvisDataStore | null> {
  const { redisUrl, redisToken } = getServerEnv();
  if (!redisUrl || !redisToken) return null;
  const key = await redisKey();
  if (!key) return null;

  const res = await fetch(`${redisUrl}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${redisToken}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: string | null };
  if (!data.result) return null;
  try {
    return JSON.parse(data.result) as JarvisDataStore;
  } catch {
    return null;
  }
}

async function writeToRedis(store: JarvisDataStore): Promise<boolean> {
  const { redisUrl, redisToken } = getServerEnv();
  if (!redisUrl || !redisToken) return false;
  const key = await redisKey();
  if (!key) return false;

  const res = await fetch(`${redisUrl}/set/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redisToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(JSON.stringify(store)),
  });
  return res.ok;
}

async function readStore(): Promise<JarvisDataStore> {
  const { redisUrl, redisToken } = getServerEnv();
  if (redisUrl && redisToken) {
    const fromRedis = await readFromRedis();
    if (fromRedis) {
      return {
        memories: Array.isArray(fromRedis.memories) ? fromRedis.memories : [],
        watchlist:
          Array.isArray(fromRedis.watchlist) && fromRedis.watchlist.length
            ? fromRedis.watchlist
            : DEFAULT_WATCHLIST,
      };
    }
    return { memories: [], watchlist: DEFAULT_WATCHLIST };
  }

  if (isVercelReadOnlyEnv()) {
    return { memories: [], watchlist: DEFAULT_WATCHLIST };
  }

  try {
    const raw = await fs.readFile(LOCAL_DATA_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<JarvisDataStore>;
    return {
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      watchlist:
        Array.isArray(parsed.watchlist) && parsed.watchlist.length
          ? parsed.watchlist
          : DEFAULT_WATCHLIST,
    };
  } catch {
    return { memories: [], watchlist: DEFAULT_WATCHLIST };
  }
}

async function writeStore(store: JarvisDataStore): Promise<void> {
  const { redisUrl, redisToken } = getServerEnv();
  if (redisUrl && redisToken) {
    await writeToRedis(store);
    return;
  }
  if (isVercelReadOnlyEnv()) {
    return;
  }
  await fs.writeFile(LOCAL_DATA_PATH, JSON.stringify(store, null, 2), "utf8");
}

export async function getAllMemories(): Promise<MemoryItem[]> {
  const store = await readStore();
  return store.memories;
}

export async function addMemory(params: {
  content: string;
  category: MemoryCategory;
  source: "auto" | "manual" | "meeting";
}): Promise<MemoryItem> {
  const store = await readStore();
  const normalized = params.content.trim();
  const existing = store.memories.find(
    (m) => m.content.toLowerCase() === normalized.toLowerCase()
  );
  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const item: MemoryItem = {
    id: crypto.randomUUID(),
    content: normalized,
    category: params.category,
    source: params.source,
    createdAt: now,
    updatedAt: now,
  };
  store.memories.unshift(item);
  await writeStore(store);
  return item;
}

export async function addMemoriesBatch(
  items: Array<{
    content: string;
    category: MemoryCategory;
    source: "auto" | "manual" | "meeting";
  }>
): Promise<MemoryItem[]> {
  if (!items.length) return [];
  const store = await readStore();
  const added: MemoryItem[] = [];
  const now = new Date().toISOString();

  for (const raw of items) {
    const normalized = raw.content.trim();
    if (!normalized) continue;
    const duplicate = store.memories.find(
      (m) => m.content.toLowerCase() === normalized.toLowerCase()
    );
    if (duplicate) continue;

    const item: MemoryItem = {
      id: crypto.randomUUID(),
      content: normalized,
      category: raw.category,
      source: raw.source,
      createdAt: now,
      updatedAt: now,
    };
    store.memories.unshift(item);
    added.push(item);
  }

  if (added.length) {
    await writeStore(store);
  }
  return added;
}

export async function updateMemory(
  id: string,
  updates: { content?: string; category?: MemoryCategory }
): Promise<MemoryItem | null> {
  const store = await readStore();
  const idx = store.memories.findIndex((m) => m.id === id);
  if (idx === -1) return null;

  store.memories[idx] = {
    ...store.memories[idx],
    ...(updates.content !== undefined
      ? { content: updates.content.trim() }
      : {}),
    ...(updates.category !== undefined ? { category: updates.category } : {}),
    updatedAt: new Date().toISOString(),
  };
  await writeStore(store);
  return store.memories[idx];
}

export async function deleteMemory(id: string): Promise<boolean> {
  const store = await readStore();
  const next = store.memories.filter((m) => m.id !== id);
  if (next.length === store.memories.length) return false;
  store.memories = next;
  await writeStore(store);
  return true;
}

export async function getWatchlist(): Promise<WatchlistItem[]> {
  const store = await readStore();
  return store.watchlist;
}

export async function saveWatchlist(
  watchlist: WatchlistItem[]
): Promise<WatchlistItem[]> {
  const store = await readStore();
  store.watchlist = watchlist
    .map((w) => ({
      symbol: w.symbol.trim().toUpperCase(),
      name: w.name.trim() || w.symbol.trim().toUpperCase(),
    }))
    .filter((w) => Boolean(w.symbol));
  await writeStore(store);
  return store.watchlist;
}

export function mergeMemories(
  serverMemories: MemoryItem[],
  clientMemories: MemoryItem[] = []
): MemoryItem[] {
  const map = new Map<string, MemoryItem>();
  for (const m of [...serverMemories, ...clientMemories]) {
    const key = m.content.trim().toLowerCase();
    const existing = map.get(key);
    if (!existing || m.updatedAt > existing.updatedAt) {
      map.set(key, m);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}
