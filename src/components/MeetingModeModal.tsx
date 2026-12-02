"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Mic,
  Square,
  Volume2,
  X,
} from "lucide-react";
import type { MeetingSummaryData, MemoryItem } from "@/lib/types";

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: {
    resultIndex: number;
    results: {
      length: number;
      [i: number]: { isFinal: boolean; [j: number]: { transcript: string } };
    };
  }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface MeetingModeModalProps {
  open: boolean;
  lang: string;
  memories: MemoryItem[];
  onClose: () => void;
  onMemoriesSaved: (items: MemoryItem[]) => void;
  onSpeak: (text: string) => void;
}

export function MeetingModeModal({
  open,
  lang,
  memories,
  onClose,
  onMemoriesSaved,
  onSpeak,
}: MeetingModeModalProps) {
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MeetingSummaryData | null>(null);

  const recRef = useRef<SpeechRecLike | null>(null);
  const shouldKeepListeningRef = useRef(false);
  useEffect(() => () => { shouldKeepListeningRef.current = false; const rec = recRef.current; if (rec) { rec.onresult = null; rec.onend = null; rec.onerror = null; try { rec.abort(); } catch {} } recRef.current = null; }, []);

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    setRecording(false);
    setInterim("");
    try {
      recRef.current?.stop();
    } catch {
      // Ignore
    }
    recRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) {
      shouldKeepListeningRef.current = false;
      try {
        recRef.current?.stop();
      } catch {
        // Ignore
      }
      recRef.current = null;
      queueMicrotask(() => {
        setRecording(false);
        setInterim("");
      });
    }
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const startListening = useCallback(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setError(
        "Web Speech API not supported in this browser. Paste or type meeting notes below."
      );
      return;
    }

    setError(null);
    shouldKeepListeningRef.current = true;
    setRecording(true);

    const launch = () => {
      if (!shouldKeepListeningRef.current) return;
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;

      rec.onresult = (ev) => {
        let finalChunk = "";
        let interimChunk = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item[0]?.transcript || "";
          if (item.isFinal) {
            finalChunk += text + " ";
          } else {
            interimChunk += text;
          }
        }
        if (finalChunk.trim()) {
          setTranscript((prev) =>
            prev ? `${prev}\n${finalChunk.trim()}` : finalChunk.trim()
          );
        }
        setInterim(interimChunk);
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed") {
          setError("Microphone permission denied.");
          stopListening();
        }
      };

      rec.onend = () => {
        if (shouldKeepListeningRef.current) {
          setTimeout(launch, 250);
        }
      };

      recRef.current = rec;
      try {
        rec.start();
      } catch {
        // Ignore
      }
    };

    launch();
  }, [lang, stopListening]);

  const handleSummarize = async () => {
    stopListening();
    const fullText = [transcript, interim].filter(Boolean).join("\n").trim();
    if (!fullText || fullText.length < 15) {
      setError("Please capture or enter a bit more conversation first.");
      return;
    }

    setSummarizing(true);
    setError(null);
    try {
      const res = await fetch("/api/meeting/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: fullText,
          memories,
          clientNowIso: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as MeetingSummaryData & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to summarize meeting");
      }
      setResult(data);
      if (data.savedMemories?.length) {
        onMemoriesSaved(data.savedMemories);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Summarization error");
    } finally {
      setSummarizing(false);
    }
  };

  if (!open) return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cyan-400/40 bg-[var(--surface-panel)]/95 shadow-[0_0_50px_var(--theme-glow)]">
        <div className="flex items-center justify-between border-b border-sky-500/20 px-5 py-4">
          <div>
            <h2 className="font-mono text-sm font-bold tracking-[0.16em] text-cyan-200 uppercase">
              Meeting Mode · Speaker Listener
            </h2>
            <p className="text-[11px] text-sky-400/80">
              Captures call/meeting audio, extracts action items & saves to Memory
            </p>
          </div>
          <button
            onClick={() => {
              stopListening();
              onClose();
            }}
            aria-label="Close Meeting Mode"
            className="rounded-full p-1.5 text-sky-400 hover:bg-sky-500/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/25 bg-[var(--surface-raised)]/90 p-3.5">
            <div className="flex items-center gap-3">
              <button
                onClick={recording ? stopListening : startListening}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  recording
                    ? "border border-cyan-300 bg-cyan-500/25 text-white shadow-[0_0_20px_var(--theme-glow)]"
                    : "border border-sky-400/50 bg-sky-500/20 text-cyan-100 hover:bg-sky-500/30"
                }`}
              >
                {recording ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Pause Capture</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    <span>{transcript ? "Resume Capture" : "Start Listening"}</span>
                  </>
                )}
              </button>

              <span className="font-mono text-xs text-cyan-300">
                {mins}:{secs}
              </span>
            </div>

            <button
              onClick={handleSummarize}
              disabled={summarizing || (!transcript.trim() && !interim.trim())}
              className="flex items-center gap-2 rounded-full border border-cyan-400/60 bg-gradient-to-r from-sky-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-[0_0_20px_var(--theme-glow)] hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              {summarizing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Summarizing...</span>
                </>
              ) : (
                <span>Summarize & Save to Memory</span>
              )}
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-blue-400/40 bg-blue-950/40 p-3 text-xs text-sky-200">
              {error}
            </div>
          )}

          {/* Transcript Editor */}
          <div>
            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-sky-400">
              Live Transcript (editable)
            </label>
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              rows={6}
              placeholder="Put your call on speaker and tap 'Start Listening' — or paste meeting notes here..."
              className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-base)] p-3 text-xs leading-relaxed text-sky-100 placeholder:text-sky-500/50 focus:border-cyan-400 focus:outline-none"
            />
            {interim && (
              <p className="mt-1.5 font-mono text-[11px] text-cyan-300/80">
                Hearing: {interim}
              </p>
            )}
          </div>

          {/* Result */}
          {result && (
            <div className="space-y-3 rounded-xl border border-cyan-400/40 bg-[var(--surface-raised)]/90 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-cyan-200">
                  <CheckCircle2 className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold">{result.title}</h3>
                </div>
                <button
                  onClick={() => onSpeak(result.spokenRecap)}
                  className="flex items-center gap-1 rounded-full border border-cyan-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] text-cyan-100 hover:bg-sky-500/25 cursor-pointer"
                >
                  <Volume2 className="h-3 w-3" />
                  <span>Recap</span>
                </button>
              </div>

              <p className="text-xs leading-relaxed text-sky-100/90">
                {result.summary}
              </p>

              {result.keyPoints?.length > 0 && (
                <div>
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-sky-400">
                    Key Points
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-xs text-sky-100/85">
                    {result.keyPoints.map((kp, i) => (
                      <li key={i}>{kp}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.actionItems?.length > 0 && (
                <div>
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                    Action Items (Saved to Memory)
                  </div>
                  <ul className="space-y-1.5">
                    {result.actionItems.map((item, i) => (
                      <li
                        key={i}
                        className="rounded-lg border border-sky-500/25 bg-[var(--surface-base)] px-3 py-2 text-xs text-sky-100"
                      >
                        <span className="font-medium text-cyan-200">
                          {item.task}
                        </span>
                        {(item.owner || item.due) && (
                          <span className="ml-2 font-mono text-[10px] text-sky-400">
                            {[item.owner, item.due].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
