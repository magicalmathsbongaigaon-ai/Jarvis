import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { atomicDocument, cloudStorageConfigured, readDocument, redisCommand } from "./durable-store";
import { readGoogleSession } from "./google-auth";
import { configuredOwner } from "./identity";
import type { MemoryCategory, MemoryItem, UserPreferences, WatchlistItem } from "./types";

const DEFAULT_WATCHLIST: WatchlistItem[] = [
  { symbol: "RELIANCE.NS", name: "Reliance Industries" },
  { symbol: "TCS.NS", name: "Tata Consultancy Services" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank" },
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "AAPL", name: "Apple" },
];

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  preferredProvider: "auto",
  voice: {
    autoSpeak: true,
    wakeWordEnabled: true,
    conversationEnabled: true,
    bargeInEnabled: true,
    useBrowserVoice: true,
    speechLang: "en-IN",
    rate: 1.06,
    pitch: 0.85,
  },
  proactive: {
    morningBriefEnabled: true,
    calendarRemindersEnabled: true,
    emailAlertsEnabled: true,
    taskFollowUpsEnabled: true,
    projectUpdatesEnabled: true,
  },
  updatedAt: new Date(0).toISOString(),
};

interface Store {
  memories: MemoryItem[];
  watchlist: WatchlistItem[];
  deleted: Record<string, string>;
  migrated: boolean;
  conversationSummary?: string;
  summaryUpdatedAt?: string;
  preferences?: UserPreferences;
}

const initial = (): Store => ({
  memories: [],
  watchlist: DEFAULT_WATCHLIST,
  deleted: {},
  migrated: false,
});

const categories = new Set<string>([
  "profile",
  "goal",
  "preference",
  "person",
  "task",
  "meeting",
  "project",
  "episodic",
  "fact",
]);

export function validMemory(value: unknown): value is MemoryItem {
  const m = value as MemoryItem;
  return Boolean(
    m &&
      typeof m.id === "string" &&
      m.id.length <= 128 &&
      typeof m.content === "string" &&
      m.content.trim() &&
      m.content.length <= 6000 &&
      typeof m.updatedAt === "string" &&
      Number.isFinite(Date.parse(m.updatedAt)) &&
      categories.has(m.category)
  );
}

async function owner() {
  const session = await readGoogleSession();
  if (session?.email) return session.email.toLowerCase();
  if (!process.env.VERCEL) return configuredOwner();
  throw new Error("Connect Google before using cloud memory.");
}

export function hasServerMemoryPersistence() {
  return cloudStorageConfigured() || !process.env.VERCEL;
}

async function load(email: string) {
  let state = await readDocument("memory", initial, email);
  if (!state.migrated && hasServerMemoryPersistence()) {
    let legacy: Partial<Store> | null = null;
    if (cloudStorageConfigured()) {
      const oldKey = `jarvis:personal_store:v2:${crypto.createHash("sha256").update(email).digest("hex")}`;
      let value: unknown = await redisCommand<string | null>(["GET", oldKey]);
      for (let i = 0; i < 2 && typeof value === "string"; i++) {
        try {
          value = JSON.parse(value);
        } catch {
          value = null;
        }
      }
      if (value && typeof value === "object") legacy = value as Partial<Store>;
    } else if (email === configuredOwner()) {
      try {
        legacy = JSON.parse(
          await fs.readFile(path.join(process.cwd(), ".jarvis-data.json"), "utf8")
        );
      } catch {}
    }
    state = await atomicDocument(
      "memory",
      initial,
      (current) => {
        if (!current.migrated) {
          current.memories = mergeMemories(
            current.memories,
            (legacy?.memories || []).filter(validMemory)
          );
          if (Array.isArray(legacy?.watchlist)) current.watchlist = legacy.watchlist;
          current.migrated = true;
        }
        return current;
      },
      email
    );
  }
  return state;
}

export async function getAllMemories() {
  const state = await load(await owner());
  return state.memories.filter((m) => !state.deleted[m.id] && !m.supersededBy);
}

export async function getDeletedMemoryIds() {
  return Object.keys((await load(await owner())).deleted);
}

export async function syncMemories(items: MemoryItem[], deletedIds: string[] = []) {
  const email = await owner();
  await load(email);
  return atomicDocument(
    "memory",
    initial,
    (state) => {
      for (const id of deletedIds.slice(0, 1000)) {
        if (typeof id === "string" && id.length <= 128) {
          state.deleted[id] = new Date().toISOString();
        }
      }
      state.memories = mergeMemories(state.memories, items.filter(validMemory)).filter(
        (m) => !state.deleted[m.id]
      );
      return {
        memories: state.memories.filter((m) => !m.supersededBy),
        deletedIds: Object.keys(state.deleted),
      };
    },
    email
  );
}

export async function addMemoriesBatch(
  items: Array<{
    content: string;
    category: MemoryCategory;
    source: "auto" | "manual" | "meeting" | "mission";
    importance?: number;
    confidence?: number;
  }>
) {
  if (!items.length) return [];
  const email = await owner();
  await load(email);
  return atomicDocument(
    "memory",
    initial,
    (state) => {
      const added: MemoryItem[] = [];
      for (const raw of items.slice(0, 50)) {
        if (
          !raw ||
          typeof raw.content !== "string" ||
          !raw.content.trim() ||
          raw.content.length > 6000 ||
          !categories.has(raw.category)
        ) {
          continue;
        }
        const normalized = raw.content.trim().toLowerCase();
        if (
          state.memories.some(
            (m) => !state.deleted[m.id] && !m.supersededBy && m.content.toLowerCase() === normalized
          )
        ) {
          continue;
        }
        const now = new Date().toISOString();
        const memory: MemoryItem = {
          id: crypto.randomUUID(),
          content: raw.content.trim(),
          category: raw.category,
          source: raw.source,
          createdAt: now,
          updatedAt: now,
          importance:
            typeof raw.importance === "number"
              ? Math.max(1, Math.min(5, Math.round(raw.importance)))
              : undefined,
          confidence:
            typeof raw.confidence === "number"
              ? Math.max(0, Math.min(1, raw.confidence))
              : undefined,
        };
        state.memories.unshift(memory);
        added.push(memory);
      }
      return added;
    },
    email
  );
}

export async function addMemory(item: {
  content: string;
  category: MemoryCategory;
  source: "auto" | "manual" | "meeting" | "mission";
  importance?: number;
  confidence?: number;
}) {
  const added = await addMemoriesBatch([item]);
  const memory =
    added[0] ||
    (await getAllMemories()).find(
      (m) => m.content.toLowerCase() === item.content.trim().toLowerCase()
    );
  if (!memory) throw new Error("Invalid memory content or category.");
  return memory;
}

export async function updateMemory(
  id: string,
  updates: { content?: string; category?: MemoryCategory; importance?: number }
) {
  const email = await owner();
  await load(email);
  return atomicDocument(
    "memory",
    initial,
    (state) => {
      const memory = state.memories.find((m) => m.id === id && !state.deleted[id]);
      if (!memory) return null;
      if (updates.content !== undefined) {
        if (
          typeof updates.content !== "string" ||
          !updates.content.trim() ||
          updates.content.length > 6000
        ) {
          throw new Error("Invalid memory content.");
        }
        memory.content = updates.content.trim();
      }
      if (updates.category !== undefined) {
        if (!categories.has(updates.category)) throw new Error("Invalid memory category.");
        memory.category = updates.category;
      }
      if (updates.importance !== undefined) {
        memory.importance = Math.max(1, Math.min(5, Math.round(updates.importance)));
      }
      memory.updatedAt = new Date().toISOString();
      return memory;
    },
    email
  );
}

export async function deleteMemory(id: string) {
  const email = await owner();
  await load(email);
  return atomicDocument(
    "memory",
    initial,
    (state) => {
      state.deleted[id] = new Date().toISOString();
      state.memories = state.memories.filter((m) => m.id !== id);
      return true;
    },
    email
  );
}

export async function recordEpisodicMemory(summary: string, importance = 3) {
  if (!summary.trim()) return null;
  return addMemory({
    content: summary.trim().slice(0, 1200),
    category: "episodic",
    source: "auto",
    importance,
  }).catch(() => null);
}

export async function getConversationSummary() {
  const state = await load(await owner());
  return {
    summary: state.conversationSummary || "",
    updatedAt: state.summaryUpdatedAt || null,
  };
}

export async function saveConversationSummary(summary: string) {
  const email = await owner();
  await load(email);
  const clean = summary.trim().slice(0, 4000);
  const now = new Date().toISOString();
  await atomicDocument(
    "memory",
    initial,
    (state) => {
      state.conversationSummary = clean;
      state.summaryUpdatedAt = now;
    },
    email
  );
  return { summary: clean, updatedAt: now };
}

export async function getUserPreferences(): Promise<UserPreferences> {
  const state = await load(await owner());
  return {
    ...DEFAULT_USER_PREFERENCES,
    ...(state.preferences || {}),
    voice: {
      ...DEFAULT_USER_PREFERENCES.voice,
      ...(state.preferences?.voice || {}),
    },
    proactive: {
      ...DEFAULT_USER_PREFERENCES.proactive,
      ...(state.preferences?.proactive || {}),
    },
  };
}

export async function saveUserPreferences(patch: Partial<UserPreferences>) {
  const email = await owner();
  await load(email);
  return atomicDocument(
    "memory",
    initial,
    (state) => {
      const current: UserPreferences = {
        ...DEFAULT_USER_PREFERENCES,
        ...(state.preferences || {}),
        voice: {
          ...DEFAULT_USER_PREFERENCES.voice,
          ...(state.preferences?.voice || {}),
        },
        proactive: {
          ...DEFAULT_USER_PREFERENCES.proactive,
          ...(state.preferences?.proactive || {}),
        },
      };
      const next: UserPreferences = {
        preferredProvider: patch.preferredProvider || current.preferredProvider,
        voice: { ...current.voice, ...(patch.voice || {}) },
        proactive: { ...current.proactive, ...(patch.proactive || {}) },
        updatedAt: new Date().toISOString(),
      };
      state.preferences = next;
      return next;
    },
    email
  );
}

export async function getMemoryStats() {
  const state = await load(await owner());
  const active = state.memories.filter((m) => !state.deleted[m.id] && !m.supersededBy);
  const byCategory: Record<string, number> = {};
  for (const item of active) {
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
  }
  return {
    total: active.length,
    byCategory,
    hasSummary: Boolean(state.conversationSummary),
    summaryUpdatedAt: state.summaryUpdatedAt || null,
  };
}

export async function getWatchlist() {
  return (await load(await owner())).watchlist;
}

export async function backgroundMemory(email = configuredOwner()) {
  return load(email);
}

export async function saveWatchlist(items: WatchlistItem[]) {
  const email = await owner();
  await load(email);
  const clean = items
    .slice(0, 30)
    .filter((w) => w && typeof w.symbol === "string" && typeof w.name === "string")
    .map((w) => ({
      symbol: w.symbol.trim().toUpperCase().slice(0, 32),
      name: w.name.trim().slice(0, 120),
    }))
    .filter((w) => w.symbol);
  return atomicDocument(
    "memory",
    initial,
    (state) => {
      state.watchlist = clean;
      return clean;
    },
    email
  );
}

export function mergeMemories(a: MemoryItem[], b: MemoryItem[] = []) {
  const byId = new Map<string, MemoryItem>();
  for (const m of [...a, ...b].filter(validMemory)) {
    const previous = byId.get(m.id);
    if (!previous || m.updatedAt > previous.updatedAt) byId.set(m.id, m);
  }
  const byContent = new Map<string, MemoryItem>();
  for (const m of [...byId.values()].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))) {
    if (!byContent.has(m.content.trim().toLowerCase())) {
      byContent.set(m.content.trim().toLowerCase(), m);
    }
  }
  return [...byContent.values()];
}
