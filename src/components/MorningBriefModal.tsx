"use client";

import {
  Calendar,
  ExternalLink,
  Loader2,
  Sparkles,
  TrendingUp,
  Volume2,
  X,
  PlaySquare,
} from "lucide-react";
import type { MorningBriefData } from "@/lib/types";

interface MorningBriefModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  data: MorningBriefData | null;
  onClose: () => void;
  onRefresh: () => void;
  onSpeak: (text: string) => void;
}

export function MorningBriefModal({
  open,
  loading,
  error,
  data,
  onClose,
  onRefresh,
  onSpeak,
}: MorningBriefModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cyan-400/40 bg-[var(--surface-panel)]/95 shadow-[0_0_50px_var(--theme-glow)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-sky-500/20 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/40 bg-sky-500/15 text-cyan-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-mono text-sm font-bold tracking-[0.16em] text-cyan-200 uppercase">
                Pre-Market Morning Brief
              </h2>
              <p className="text-[11px] text-sky-400/80">
                Calendar · YouTube · Watchlist (Google Search Grounded)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {data && (
              <button
                onClick={() => onSpeak(data.spokenScript)}
                className="flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-sky-500/25 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Speak</span>
              </button>
            )}
            <button
              onClick={onRefresh}
              disabled={loading}
              className="rounded-full border border-sky-500/30 bg-sky-950/60 px-3 py-1.5 text-xs text-sky-200 hover:border-cyan-400/50 disabled:opacity-50 cursor-pointer"
            >
              {loading ? "Scanning..." : "Refresh"}
            </button>
            <button
              onClick={onClose}
              aria-label="Close Morning Brief"
              className="rounded-full p-1.5 text-sky-400 hover:bg-sky-500/15 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading && !data && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
              <p className="mt-3 font-mono text-xs tracking-wider text-cyan-200">
                PULLING CALENDAR, YOUTUBE & LIVE MARKET INTEL...
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-blue-400/40 bg-blue-950/40 p-4 text-sm text-sky-200">
              {error}
            </div>
          )}

          {data && (
            <>
              <div className="rounded-xl border border-cyan-400/30 bg-sky-500/10 p-4">
                <p className="text-sm font-medium text-cyan-100">
                  {data.greeting}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-sky-500/25 bg-[var(--surface-raised)]/80 p-4">
                  <div className="mb-2 flex items-center gap-2 font-mono text-xs font-semibold text-cyan-300 uppercase">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Today&apos;s Calendar</span>
                  </div>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-sky-100/90">
                    {data.calendarSummary}
                  </p>
                </div>

                <div className="rounded-xl border border-sky-500/25 bg-[var(--surface-raised)]/80 p-4">
                  <div className="mb-2 flex items-center gap-2 font-mono text-xs font-semibold text-cyan-300 uppercase">
                    <PlaySquare className="h-3.5 w-3.5" />
                    <span>YouTube Telemetry</span>
                  </div>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-sky-100/90">
                    {data.youtubeSummary}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-sky-500/30 bg-[var(--surface-raised)]/90 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-cyan-300 uppercase">
                    <TrendingUp className="h-3.5 w-3.5" />
                    <span>Watchlist Market Brief</span>
                  </div>
                  <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] text-cyan-200">
                    {data.disclaimer}
                  </span>
                </div>
                <div className="whitespace-pre-line text-xs leading-relaxed text-sky-100/95">
                  {data.marketBrief}
                </div>

                {data.sources.length > 0 && (
                  <div className="mt-3 border-t border-sky-500/20 pt-3">
                    <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-sky-400">
                      Google Search Sources
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.sources.map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-950/60 px-2.5 py-1 text-[11px] text-cyan-200 hover:border-cyan-400/60"
                        >
                          <span className="max-w-[180px] truncate">
                            {src.title}
                          </span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-sky-500/20 bg-sky-950/30 px-3 py-2 text-center font-mono text-[11px] text-cyan-300/90">
                {data.disclaimer}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
