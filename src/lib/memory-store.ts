import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { atomicDocument, cloudStorageConfigured, readDocument, redisCommand } from "./durable-store";
import { readGoogleSession } from "./google-auth";
import { configuredOwner } from "./identity";
import type { MemoryCategory, MemoryItem, WatchlistItem } from "./types";
const DEFAULT_WATCHLIST = [{ symbol: "RELIANCE.NS", name: "Reliance Industries" }, { symbol: "TCS.NS", name: "Tata Consultancy Services" }, { symbol: "HDFCBANK.NS", name: "HDFC Bank" }, { symbol: "NVDA", name: "NVIDIA" }, { symbol: "AAPL", name: "Apple" }];
interface Store { memories: MemoryItem[]; watchlist: WatchlistItem[]; deleted: Record<string, string>; migrated: boolean }
const initial = (): Store => ({ memories: [], watchlist: DEFAULT_WATCHLIST, deleted: {}, migrated: false });
const categories = new Set(["profile", "goal", "preference", "person", "task", "meeting", "fact"]);
export function validMemory(value: unknown): value is MemoryItem { const m = value as MemoryItem; return Boolean(m && typeof m.id === "string" && m.id.length <= 128 && typeof m.content === "string" && m.content.trim() && m.content.length <= 6000 && typeof m.updatedAt === "string" && Number.isFinite(Date.parse(m.updatedAt)) && categories.has(m.category)); }
async function owner() { const session = await readGoogleSession(); if (session?.email) return session.email.toLowerCase(); if (!process.env.VERCEL) return configuredOwner(); throw new Error("Connect Google before using cloud memory."); }
export function hasServerMemoryPersistence() { return cloudStorageConfigured() || !process.env.VERCEL; }
async function load(email: string) {
  let state = await readDocument("memory", initial, email);
  if (!state.migrated && hasServerMemoryPersistence()) {
    let legacy: Partial<Store> | null = null;
    if (cloudStorageConfigured()) {
      const oldKey = `jarvis:personal_store:v2:${crypto.createHash("sha256").update(email).digest("hex")}`;
      let value: unknown = await redisCommand<string | null>(["GET", oldKey]);
      for (let i = 0; i < 2 && typeof value === "string"; i++) { try { value = JSON.parse(value); } catch { value = null; } }
      if (value && typeof value === "object") legacy = value as Partial<Store>;
    } else if (email === configuredOwner()) { try { legacy = JSON.parse(await fs.readFile(path.join(process.cwd(), ".jarvis-data.json"), "utf8")); } catch {} }
    state = await atomicDocument("memory", initial, (current) => { if (!current.migrated) { current.memories = mergeMemories(current.memories, (legacy?.memories || []).filter(validMemory)); if (Array.isArray(legacy?.watchlist)) current.watchlist = legacy.watchlist; current.migrated = true; } return current; }, email);
  }
  return state;
}
export async function getAllMemories() { const state = await load(await owner()); return state.memories.filter((m) => !state.deleted[m.id]); }
export async function getDeletedMemoryIds() { return Object.keys((await load(await owner())).deleted); }
export async function syncMemories(items: MemoryItem[], deletedIds: string[] = []) {
  const email = await owner(); await load(email);
  return atomicDocument("memory", initial, (state) => { for (const id of deletedIds.slice(0, 1000)) if (typeof id === "string" && id.length <= 128) state.deleted[id] = new Date().toISOString(); state.memories = mergeMemories(state.memories, items.filter(validMemory)).filter((m) => !state.deleted[m.id]); return { memories: state.memories, deletedIds: Object.keys(state.deleted) }; }, email);
}
export async function addMemoriesBatch(items: Array<{ content: string; category: MemoryCategory; source: "auto" | "manual" | "meeting" }>) {
  if (!items.length) return []; const email = await owner(); await load(email);
  return atomicDocument("memory", initial, (state) => { const added: MemoryItem[] = []; for (const raw of items.slice(0, 50)) { if (!raw || typeof raw.content !== "string" || !raw.content.trim() || raw.content.length > 6000 || !categories.has(raw.category)) continue; if (state.memories.some((m) => m.content.toLowerCase() === raw.content.trim().toLowerCase())) continue; const now = new Date().toISOString(); const memory = { ...raw, content: raw.content.trim(), id: crypto.randomUUID(), createdAt: now, updatedAt: now }; state.memories.unshift(memory); added.push(memory); } return added; }, email);
}
export async function addMemory(item: { content: string; category: MemoryCategory; source: "auto" | "manual" | "meeting" }) { const added = await addMemoriesBatch([item]); const memory = added[0] || (await getAllMemories()).find((m) => m.content.toLowerCase() === item.content.trim().toLowerCase()); if (!memory) throw new Error("Invalid memory content or category."); return memory; }
export async function updateMemory(id: string, updates: { content?: string; category?: MemoryCategory }) {
  const email = await owner(); await load(email);
  return atomicDocument("memory", initial, (state) => { const memory = state.memories.find((m) => m.id === id && !state.deleted[id]); if (!memory) return null; if (updates.content !== undefined) { if (typeof updates.content !== "string" || !updates.content.trim() || updates.content.length > 6000) throw new Error("Invalid memory content."); memory.content = updates.content.trim(); } if (updates.category !== undefined) { if (!categories.has(updates.category)) throw new Error("Invalid memory category."); memory.category = updates.category; } memory.updatedAt = new Date().toISOString(); return memory; }, email);
}
export async function deleteMemory(id: string) { const email = await owner(); await load(email); return atomicDocument("memory", initial, (state) => { state.deleted[id] = new Date().toISOString(); state.memories = state.memories.filter((m) => m.id !== id); return true; }, email); }
export async function getWatchlist() { return (await load(await owner())).watchlist; }
export async function backgroundMemory(email = configuredOwner()) { return load(email); }
export async function saveWatchlist(items: WatchlistItem[]) { const email = await owner(); await load(email); const clean = items.slice(0, 30).filter((w) => w && typeof w.symbol === "string" && typeof w.name === "string").map((w) => ({ symbol: w.symbol.trim().toUpperCase().slice(0, 32), name: w.name.trim().slice(0, 120) })).filter((w) => w.symbol); return atomicDocument("memory", initial, (state) => { state.watchlist = clean; return clean; }, email); }
export function mergeMemories(a: MemoryItem[], b: MemoryItem[] = []) { const byId = new Map<string, MemoryItem>(); for (const m of [...a, ...b].filter(validMemory)) { const previous = byId.get(m.id); if (!previous || m.updatedAt > previous.updatedAt) byId.set(m.id, m); } const byContent = new Map<string, MemoryItem>(); for (const m of [...byId.values()].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))) if (!byContent.has(m.content.trim().toLowerCase())) byContent.set(m.content.trim().toLowerCase(), m); return [...byContent.values()]; }
