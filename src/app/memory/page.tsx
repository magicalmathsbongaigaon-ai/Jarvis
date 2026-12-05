"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Brain,
  Check,
  Edit3,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { TopHudNav } from "@/components/TopHudNav";
import { ActionApproval } from "@/components/ActionApproval";
import {
  loadLocalMemories,
  setStorageIdentity,
  syncLocalMemories,
  markMemoryDeleted,
  loadLocalWatchlist,
  mergeClientMemories,
  saveLocalMemories,
  saveLocalWatchlist,
} from "@/lib/client-storage";
import type {
  AppStatusResponse,
  MemoryCategory,
  MemoryItem,
  WatchlistItem,
} from "@/lib/types";

const CATEGORIES: Array<{ value: MemoryCategory | "all"; label: string }> = [
  { value: "all", label: "All" },
  { value: "profile", label: "Profile" },
  { value: "goal", label: "Goals" },
  { value: "project", label: "Projects" },
  { value: "preference", label: "Preferences" },
  { value: "person", label: "People" },
  { value: "task", label: "Tasks" },
  { value: "meeting", label: "Meetings" },
  { value: "episodic", label: "Episodes" },
  { value: "fact", label: "Facts" },
];

export default function MemoryPage() {
  const [status, setStatus] = useState<AppStatusResponse | null>(null);
  const [deletePreview, setDeletePreview] = useState<{ id: string; content: string; token: string } | null>(null);
  const [syncError, setSyncError] = useState("");
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [filterCat, setFilterCat] = useState<MemoryCategory | "all">("all");
  const [search, setSearch] = useState("");

  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState<MemoryCategory>("fact");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editCategory, setEditCategory] = useState<MemoryCategory>("fact");

  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [tickerSymbol, setTickerSymbol] = useState("");
  const [tickerName, setTickerName] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/status").then((r) => r.json()).then(async (d: AppStatusResponse) => {
      if (cancelled) return; setStatus(d); setStorageIdentity(d.ownerAllowed ? d.google.email : undefined, Boolean(d.isWorkspaceOwner));
      if (!d.ownerAllowed) return;
      setMemories(loadLocalMemories()); setWatchlist(loadLocalWatchlist());
      if (d.hasServerMemoryStore) { try { const items = await syncLocalMemories(); if (!cancelled) setMemories(items); } catch { if (!cancelled) setSyncError("Cloud sync is unavailable. Device changes are kept locally and will retry when you reopen Memory."); } }
      if (!d.hasServerMemoryStore) return;
      try { const r = await fetch("/api/watchlist"); const data = await r.json(); if (r.ok && Array.isArray(data.watchlist) && !cancelled) { setWatchlist(data.watchlist); saveLocalWatchlist(data.watchlist); } } catch {}
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const filteredMemories = useMemo(() => {
    return memories.filter((m) => {
      if (filterCat !== "all" && m.category !== filterCat) return false;
      if (
        search.trim() &&
        !m.content.toLowerCase().includes(search.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [filterCat, memories, search]);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = newContent.trim();
    if (!content) return;

    const now = new Date().toISOString();
    let created: MemoryItem = {
      id: crypto.randomUUID(),
      content,
      category: newCategory,
      source: "manual",
      createdAt: now,
      updatedAt: now,
    };

    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, category: newCategory, source: "manual" }),
      });
      if (res.ok) {
        const data = (await res.json()) as { memory: MemoryItem };
        created = data.memory;
      }
    } catch {
      // Local fallback already constructed
    }

    const updated = mergeClientMemories([created], memories);
    setMemories(updated);
    saveLocalMemories(updated);
    setNewContent("");
  };

  const handleSaveEdit = async (id: string) => {
    const content = editContent.trim();
    if (!content) return;

    try {
      await fetch("/api/memories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, content, category: editCategory }),
      });
    } catch {
      // Ignore
    }

    const updated = memories.map((m) =>
      m.id === id
        ? {
            ...m,
            content,
            category: editCategory,
            updatedAt: new Date().toISOString(),
          }
        : m
    );
    setMemories(updated);
    saveLocalMemories(updated);
    setEditingId(null);
  };

  const handleDelete = async (id: string) => {
    if (!status?.hasServerMemoryStore) { const memory = memories.find((item) => item.id === id); if (memory && window.confirm(`Delete this device-only memory?\n${memory.content}`)) { markMemoryDeleted(id); const remaining = memories.filter((item) => item.id !== id); setMemories(remaining); saveLocalMemories(remaining); } return; }
    try { const response = await fetch(`/api/memories?id=${encodeURIComponent(id)}`, { method: "DELETE" }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not prepare deletion."); const memory = memories.find((m) => m.id === id); if (memory) setDeletePreview({ id, content: memory.content, token: data.approvalToken }); } catch (err) { setSyncError(err instanceof Error ? err.message : "Deletion failed."); }
  };

  const handleAddTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const symbol = tickerSymbol.trim().toUpperCase();
    if (!symbol) return;
    if (watchlist.some((w) => w.symbol === symbol)) return;

    const next = [
      ...watchlist,
      { symbol, name: tickerName.trim() || symbol },
    ];
    setWatchlist(next);
    saveLocalWatchlist(next);
    setTickerSymbol("");
    setTickerName("");

    await fetch("/api/watchlist", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ watchlist: next }),
    }).catch(() => {});
  };

  const handleRemoveTicker = async (symbol: string) => {
    const next = watchlist.filter((w) => w.symbol !== symbol);
    setWatchlist(next);
    saveLocalWatchlist(next);

    await fetch("/api/watchlist", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ watchlist: next }),
    }).catch(() => {});
  };

  return (
    <div className="flex min-h-screen flex-col">
      <TopHudNav status={status} />

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6">
        {syncError && <p role="alert" className="rounded-xl border border-amber-400/30 p-3 text-sm text-amber-200">{syncError}</p>}
        {deletePreview && <section className="rounded-xl border border-cyan-400/30 p-4"><p className="text-sm text-cyan-100">Delete this exact memory?</p><p className="mt-2 text-sm text-sky-200">{deletePreview.content}</p><ActionApproval key={deletePreview.token} token={deletePreview.token} onComplete={() => { markMemoryDeleted(deletePreview.id); const remaining = memories.filter((m) => m.id !== deletePreview.id); setMemories(remaining); saveLocalMemories(remaining); setDeletePreview(null); }} /></section>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-mono text-lg font-bold tracking-[0.14em] text-cyan-200 uppercase">
              <Brain className="h-5 w-5 text-cyan-400" />
              <span>Neural Memory Bank</span>
            </h1>
            <p className="text-xs text-sky-400/85">
              Facts Jarvis remembers automatically from your chats & meetings. Sent with every request.
            </p>
          </div>
          <span className="rounded-full border border-cyan-400/35 bg-sky-500/15 px-3 py-1 font-mono text-xs text-cyan-200">
            {memories.length} Stored Memories
          </span>
        </div>

        {/* Add Memory Form */}
        <form
          onSubmit={handleAddMemory}
          className="flex flex-col gap-2.5 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-4 sm:flex-row"
        >
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Teach Jarvis something... e.g. 'My channel covers AI & tech tutorials in Hinglish'"
            className="flex-1 rounded-xl border border-sky-500/30 bg-[var(--surface-base)] px-3.5 py-2 text-sm text-sky-50 placeholder:text-sky-500/50 focus:border-cyan-400 focus:outline-none"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            className="rounded-xl border border-sky-500/30 bg-[var(--surface-base)] px-3 py-2 text-xs text-sky-200 focus:border-cyan-400 focus:outline-none"
          >
            {CATEGORIES.filter((c) => c.value !== "all").map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!newContent.trim()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add Memory</span>
          </button>
        </form>

        {/* Search & Category Filter */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setFilterCat(cat.value)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                  filterCat === cat.value
                    ? "border border-cyan-400 bg-sky-500/25 text-cyan-100"
                    : "border border-sky-500/25 bg-sky-950/40 text-sky-300 hover:border-sky-400/50"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 rounded-full border border-sky-500/30 bg-[var(--surface-base)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-sky-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search memories..."
              className="w-44 bg-transparent text-xs text-sky-100 placeholder:text-sky-500/60 focus:outline-none"
            />
          </div>
        </div>

        {/* Memory Cards */}
        <div className="grid gap-3 sm:grid-cols-2">
          {filteredMemories.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-sky-500/20 bg-[var(--surface-panel)]/60 p-8 text-center text-sm text-sky-400">
              No memories here yet, Boss. Chat with Jarvis or add one above.
            </div>
          ) : (
            filteredMemories.map((mem) => (
              <div
                key={mem.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/90 p-4 hover:border-cyan-400/45 transition-colors"
              >
                {editingId === mem.id ? (
                  <div className="space-y-2.5">
                    <textarea
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      rows={3}
                      className="w-full rounded-xl border border-cyan-400/50 bg-[var(--surface-base)] p-2.5 text-xs text-sky-100 focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) =>
                          setEditCategory(e.target.value as MemoryCategory)
                        }
                        className="rounded-lg border border-sky-500/30 bg-[var(--surface-base)] px-2.5 py-1 text-xs text-sky-200"
                      >
                        {CATEGORIES.filter((c) => c.value !== "all").map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(mem.id)}
                          className="flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-slate-950 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-sky-500/30 p-1 text-sky-300 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm leading-relaxed text-sky-50">
                        {mem.content}
                      </p>
                    </div>
                    <div className="flex items-center justify-between border-t border-sky-500/15 pt-2.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-200">
                          {mem.category}
                        </span>
                        <span className="font-mono text-[10px] text-sky-400/75">
                          {mem.source}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(mem.id);
                            setEditContent(mem.content);
                            setEditCategory(mem.category);
                          }}
                          aria-label="Edit memory"
                          className="rounded-lg p-1.5 text-sky-400 hover:bg-sky-500/15 hover:text-cyan-200 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(mem.id)}
                          aria-label="Delete memory"
                          className="rounded-lg p-1.5 text-sky-400 hover:bg-sky-500/15 hover:text-white cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        {/* Stock Watchlist Section */}
        <section className="rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-mono text-sm font-bold tracking-[0.14em] text-cyan-200 uppercase">
                <TrendingUp className="h-4 w-4 text-cyan-400" />
                <span>Morning Brief Stock Watchlist</span>
              </h2>
              <p className="text-xs text-sky-400/80">
                Tickers scanned via Gemini Google Search grounding in your Morning Brief.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAddTicker}
            className="mb-4 flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={tickerSymbol}
              onChange={(e) => setTickerSymbol(e.target.value)}
              placeholder="Ticker e.g. INFY.NS or TSLA"
              className="rounded-xl border border-sky-500/30 bg-[var(--surface-base)] px-3 py-2 text-xs text-sky-100 placeholder:text-sky-500/50 focus:border-cyan-400 focus:outline-none"
            />
            <input
              type="text"
              value={tickerName}
              onChange={(e) => setTickerName(e.target.value)}
              placeholder="Company name (optional)"
              className="flex-1 rounded-xl border border-sky-500/30 bg-[var(--surface-base)] px-3 py-2 text-xs text-sky-100 placeholder:text-sky-500/50 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!tickerSymbol.trim()}
              className="rounded-xl border border-cyan-400/50 bg-sky-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-sky-500/30 disabled:opacity-40 cursor-pointer"
            >
              Add Ticker
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {watchlist.map((item) => (
              <div
                key={item.symbol}
                className="flex items-center gap-2 rounded-full border border-cyan-400/35 bg-[var(--surface-raised)] px-3 py-1.5 text-xs"
              >
                <span className="font-mono font-bold text-cyan-200">
                  {item.symbol}
                </span>
                <span className="text-sky-300/80">{item.name}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTicker(item.symbol)}
                  className="text-sky-400 hover:text-white cursor-pointer"
                  aria-label={`Remove ${item.symbol}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
