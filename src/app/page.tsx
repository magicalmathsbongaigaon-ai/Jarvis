"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarCheck,
  Ear,
  Mic,
  MicOff,
  NotebookPen,
  Send,
  Sparkles,
  Square,
  Sunrise,
  Trash2,
  Volume2,
  VolumeX,
  Globe,
  MessageCircle,
} from "lucide-react";
import { JarvisCore, type CoreState } from "@/components/JarvisCore";
import { ActionApproval } from "@/components/ActionApproval";
import { MeetingModeModal } from "@/components/MeetingModeModal";
import { MorningBriefModal } from "@/components/MorningBriefModal";
import { TopHudNav } from "@/components/TopHudNav";
import { ScreenAwakeControl } from "@/components/ScreenAwakeControl";
import { useVoiceEngine } from "@/hooks/useVoiceEngine";
import { readChatResponse } from "@/lib/chat-stream";
import { getLaunchTarget, launchExternal } from "@/lib/external-links";
import { resolveQuickCommand } from "@/lib/quick-commands";
import { ExternalLaunchLinks } from "@/components/ExternalLaunchLinks";
import { WAKE_STORAGE_KEY, wakeEnabledByDefault } from "@/lib/appearance";
import {
  loadLocalChat,
  setStorageIdentity,
  syncLocalMemories,
  loadLocalMemories,
  loadLocalWatchlist,
  mergeClientMemories,
  saveLocalChat,
  saveLocalMemories,
} from "@/lib/client-storage";
import type {
  AppStatusResponse,
  ChatActionResult,
  ChatMessage,
  MemoryCategory,
  MemoryItem,
  MorningBriefData,
} from "@/lib/types";

export default function JarvisHomePage() {
  const [status, setStatus] = useState<AppStatusResponse | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [lastError, setLastError] = useState(false);

  const [wakeWordEnabled, setWakeWordEnabled] = useState(true);
  const [voicePrefsReady, setVoicePrefsReady] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speechLang, setSpeechLang] = useState("en-IN");
  const [fastVoice, setFastVoice] = useState(true);
  const [conversationEnabled, setConversationEnabled] = useState(true);
  const [research, setResearch] = useState(false);
  const [online, setOnline] = useState(true);
  const sendingRef = useRef(false);
  const messagesStartedRef = useRef(false);
  const executions = useRef(new Set<string>());
  const requestRef = useRef<AbortController | null>(null);

  // Morning Brief modal state
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [briefData, setBriefData] = useState<MorningBriefData | null>(null);

  // Meeting Mode modal state
  const [meetingOpen, setMeetingOpen] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Identity is established before reading device-specific personal data.
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/status", { cache: "no-store", signal: AbortSignal.timeout(12000) }).then((r) => { if (!r.ok) throw new Error("Status unavailable"); return r.json(); }).then(async (d: AppStatusResponse) => {
      if (cancelled) return;
      setStatus(d); setStorageIdentity(d.ownerAllowed ? d.google.email : undefined, Boolean(d.isWorkspaceOwner));
      setMemories(d.ownerAllowed ? loadLocalMemories() : []); if (!messagesStartedRef.current) setMessages(d.ownerAllowed ? loadLocalChat() : []);
      if (d.ownerAllowed && d.hasServerMemoryStore) { try { const merged = await syncLocalMemories(); if (!cancelled) setMemories(merged); } catch {} }
    }).catch(() => { if (!cancelled) setStatusError(true); });
    queueMicrotask(() => {
      try { setFastVoice(localStorage.getItem("jarvis-voice-mode-v2") !== "natural"); setWakeWordEnabled(wakeEnabledByDefault(localStorage.getItem(WAKE_STORAGE_KEY))); setConversationEnabled(localStorage.getItem("jarvis-conversation") !== "false"); } catch {}
      setVoicePrefsReady(true);
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!status?.ownerAllowed || !status.hasServerMemoryStore || isThinking) return;
    let cancelled = false;
    const sync = () => { if (document.visibilityState === "visible" && navigator.onLine) void syncLocalMemories().then((items) => { if (!cancelled) setMemories(items); }).catch(() => {}); };
    const timer = setInterval(sync, 30000); window.addEventListener("focus", sync);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener("focus", sync); };
  }, [status, isThinking]);

  useEffect(() => {
    const log = chatEndRef.current?.parentElement;
    log?.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
  }, [messages, isThinking]);
  useEffect(() => {
    const network = () => setOnline(navigator.onLine);
    const execution = (event: Event) => { const detail = (event as CustomEvent<{ id: string; busy: boolean }>).detail; if (!detail?.id) return; if (detail.busy) executions.current.add(detail.id); else executions.current.delete(detail.id); setExecuting(executions.current.size > 0); };
    network(); window.addEventListener("online", network); window.addEventListener("offline", network); window.addEventListener("jarvis-execution", execution);
    return () => { window.removeEventListener("online", network); window.removeEventListener("offline", network); window.removeEventListener("jarvis-execution", execution); requestRef.current?.abort(); };
  }, []);

  const sendMessageRef = useRef<(text: string) => void>(() => {});

  const {
    speechSupported,
    isListening,
    isWakeReady,
    isSpeaking,
    interimTranscript,
    audioLevel,
    voiceError,
    startDirectListening,
    prepareVoice,
    stopSpeaking,
    speak,
    armFollowUp,
    endConversation,
  } = useVoiceEngine({
    lang: speechLang,
    wakeWordEnabled,
    useBrowserVoice: fastVoice || !status?.ownerAllowed,
    conversationEnabled,
    paused: !voicePrefsReady || meetingOpen || briefOpen || isThinking,
    blockedReason: !voicePrefsReady ? "Loading voice settings. Try again in a moment." : isThinking ? "Jarvis is processing your last command. Please wait for the reply." : "Close Meeting Mode or the morning brief to use the microphone.",
    onCommand: (transcript) => sendMessageRef.current(transcript),
  });

  const handleOpenMorningBrief = useCallback(async () => {
    setBriefOpen(true);
    setBriefLoading(true);
    setBriefError(null);
    try {
      const watchlist = loadLocalWatchlist();
      const timezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/morning-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memories,
          watchlist,
          clientNowIso: new Date().toISOString(),
          timezone,
        }),
      });
      const data = (await res.json()) as MorningBriefData & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate morning brief");
      }
      setBriefData(data);
      if (autoSpeak && data.spokenScript) {
        void speak(data.spokenScript);
      }
    } catch (err) {
      setBriefError(
        err instanceof Error ? err.message : "Morning Brief failed"
      );
    } finally {
      setBriefLoading(false);
    }
  }, [autoSpeak, memories, speak]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sendingRef.current) return;
      sendingRef.current = true;
      messagesStartedRef.current = true;
      setLastError(false);
      stopSpeaking();

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        timestamp: new Date().toISOString(),
      };

      const nextMessages = [...messages, userMsg];
      setMessages(nextMessages);
      if (status?.ownerAllowed) saveLocalChat(nextMessages);
      setInputText("");
      const local = resolveQuickCommand(text, memories);
      if (local?.actionResult?.type === "open_url" && local.actionResult.url) {
        const reply: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: local.reply, actionResult: local.actionResult, timestamp: new Date().toISOString() };
        const completed = [...nextMessages, reply]; setMessages(completed);
        if (status?.ownerAllowed) saveLocalChat(completed);
        try {
          launchExternal(local.actionResult.url, { mobile: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia("(display-mode: standalone)").matches, userAgent: navigator.userAgent, openBlank: () => window.open("about:blank", "_blank"), navigate: (url) => window.location.assign(url) }, local.actionResult.preferApp !== false);
        } catch { setLastError(true); }
        sendingRef.current = false; return;
      }
      setIsThinking(true);
      const assistantId = crypto.randomUUID();
      let earlyReply = "";

      try {
        requestRef.current = new AbortController();
        const timezone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
        const res = await fetch(status?.ownerAllowed ? "/api/chat" : "/api/talk", {
          signal: requestRef.current.signal,
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
          body: JSON.stringify({
            message: text,
            research,
            history: messages.slice(-16).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            memories,
            clientNowIso: new Date().toISOString(),
            timezone,
          }),
        });

        const data = await readChatResponse<{
          reply?: string;
          savedMemories?: MemoryItem[];
          extractedMemories?: Array<{
            content: string;
            category: MemoryCategory;
          }>;
          actionResult?: ChatActionResult | null;
          error?: string;
          sources?: ChatMessage["sources"];
          searchSuggestions?: string;
        }>(res, (reply) => {
          earlyReply = reply;
          setMessages([...nextMessages, {
            id: assistantId,
            role: "assistant",
            content: reply,
            timestamp: new Date().toISOString(),
          }]);
          if (autoSpeak && reply) void speak(reply);
        });

        if (!res.ok) {
          throw new Error(data.error || "Jarvis neural core failed to respond.");
        }

        // Merge newly saved memories into client state & localStorage
        let savedLabels: string[] = [];
        if (data.savedMemories?.length) {
          const merged = mergeClientMemories(data.savedMemories, memories);
          setMemories(merged);
          saveLocalMemories(merged);
          savedLabels = data.savedMemories.map((m) => m.content);
        } else if (data.extractedMemories?.length) {
          const now = new Date().toISOString();
          const fallbackItems: MemoryItem[] = data.extractedMemories.map((m) => ({
            id: crypto.randomUUID(),
            content: m.content,
            category: m.category,
            source: "auto",
            createdAt: now,
            updatedAt: now,
          }));
          const merged = mergeClientMemories(fallbackItems, memories);
          setMemories(merged);
          saveLocalMemories(merged);
          savedLabels = fallbackItems.map((m) => m.content);
        }

        let finalAction = data.actionResult || null;
        let websiteToOpen: string | null = null;
        let preferApp = false;
        if (finalAction?.type === "open_url" && finalAction.url) {
          const target = getLaunchTarget(finalAction.url, navigator.userAgent);
          if (!target) {
            finalAction = { ...finalAction, url: undefined, message: "That link is unsupported. Ask for the official website, Boss." };
          } else if (target.appUrl && finalAction.preferApp !== false && !/\b(?:website|web version)\b/i.test(text)) {
            websiteToOpen = target.webUrl;
            preferApp = true;
            finalAction = {
              ...finalAction,
              message: `Trying to open ${target.appName}. If the browser blocks it, use Open app below.`,
            };
          } else {
            websiteToOpen = target.webUrl;
            finalAction = { ...finalAction, message: `Opening ${finalAction.label || "website"}, Boss.` };
          }
        }

        const assistantMsg: ChatMessage = {
          id: assistantId,
          role: "assistant",
          content: data.reply || "Ready, Boss.",
          timestamp: new Date().toISOString(),
          memoriesSaved: savedLabels.length ? savedLabels : undefined,
          actionResult: finalAction,
          sources: data.sources,
          searchSuggestions: data.searchSuggestions,
        };

        const finalMessages = [...nextMessages, assistantMsg];
        setMessages(finalMessages);
        if (status?.ownerAllowed) saveLocalChat(finalMessages);

        if (websiteToOpen) {
          stopSpeaking();
          launchExternal(websiteToOpen, {
            userAgent: navigator.userAgent,
            mobile: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
              || window.matchMedia("(display-mode: standalone)").matches,
            openBlank: () => window.open("about:blank", "_blank"),
            navigate: (url) => window.location.assign(url),
          }, preferApp);
          return;
        }

        if (autoSpeak && assistantMsg.content && !earlyReply) {
          void speak(assistantMsg.content);
        }
        armFollowUp();

        if (data.actionResult?.type === "open_morning_brief") {
          void handleOpenMorningBrief();
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setLastError(true);
        const errMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content:
            err instanceof Error
              ? `System alert, Boss: ${err.message}`
              : "System alert, Boss: Connection interrupted.",
          timestamp: new Date().toISOString(),
        };
        const finalMessages: ChatMessage[] = [
          ...nextMessages,
          ...(earlyReply ? [{ id: assistantId, role: "assistant" as const, content: earlyReply, timestamp: new Date().toISOString() }] : []),
          errMsg,
        ];
        setMessages(finalMessages);
        if (status?.ownerAllowed) saveLocalChat(finalMessages);
      } finally {
        sendingRef.current = false;
        setIsThinking(false);
      }
    },
    [
      autoSpeak,
      handleOpenMorningBrief,
      memories,
      messages,
      speak,
      stopSpeaking,
      armFollowUp,
      research,
      status,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const coreState: CoreState = useMemo(() => {
    if (executing) return "executing";
    if (isSpeaking) return "speaking";
    if (lastError || voiceError) return "error";
    if (briefLoading || (isThinking && (research || /\b(latest|news|weather|price|look up|search)\b/i.test(messages.at(-1)?.content || "")))) return "searching";
    if (isThinking) return "thinking";
    if (isListening) return "listening";
    if (wakeWordEnabled && isWakeReady) return "armed";
    return "idle";
  }, [isListening, isSpeaking, isThinking, isWakeReady, wakeWordEnabled, executing, lastError, voiceError, research, briefLoading, messages]);

  const handleClearChat = () => {
    if (sendingRef.current) return;
    if (!window.confirm("Clear the conversation saved on this device? Your saved memories will remain.")) return;
    stopSpeaking();
    endConversation();
    setMessages([]);
    if (status?.ownerAllowed) saveLocalChat([]);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <TopHudNav status={status} />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-8 pt-4">
        {status && !status.ownerAllowed && <div className="mb-4 rounded-xl border border-cyan-400/40 p-4 text-sm text-cyan-100">Voice chat works without signing in. <Link href="/workspace" className="underline">Sign in</Link> for your private memories, Gmail, Calendar and Instagram.</div>}
        {statusError && <p role="status" className="mb-3 text-xs text-sky-300">Account status could not load. Guest voice chat and supported app commands remain available.</p>}
        <header className="mission-header mb-4 flex flex-wrap items-end justify-between gap-3 p-4 sm:p-7">
          <div><p className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-300">Personal intelligence / command centre</p>
            <h1 className="mt-2 text-2xl font-light tracking-[0.16em] text-sky-50 sm:text-4xl">J.A.R.V.I.S.</h1>
            <p className="mt-2 hidden text-sm text-sky-300 sm:block">At your service, Boss. What are we working on?</p></div>
          <div className="flex gap-5 font-mono text-[10px] uppercase tracking-wider text-sky-300">
            <div><span className="block text-sky-400">Connection</span><span className="mt-1 block text-cyan-100">{online ? "Cloud access" : "Offline"}</span></div>
            <div><span className="block text-sky-400">Memory</span><span className="mt-1 block text-cyan-100">{memories.length} records</span></div>
            <div><span className="block text-sky-400">Google</span><span className="mt-1 block text-cyan-100">{status?.google.connected ? "Linked" : "Not linked"}</span></div>
          </div>
        </header>
        {!online && <p role="alert" className="mb-3 rounded-xl border border-amber-400/40 p-3 text-sm text-amber-200">Mobile internet is unavailable. Saved conversation is visible; AI and Google actions need a connection.</p>}
        {/* Missing Key Notice (only shown if keys aren't configured yet) */}
        {status && (!status.hasGeminiKey || (!fastVoice && !status.hasElevenLabs)) && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/35 bg-sky-950/50 px-3.5 py-2.5 text-xs text-sky-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-cyan-300" />
              <span>
                {!status.hasGeminiKey
                  ? "Add GEMINI_API_KEY in .env.local to activate Jarvis's brain."
                  : "Configure your ElevenLabs API key and voice ID to use your provided voice."}
              </span>
            </div>
          </div>
        )}

        {/* Quick Mode Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/20 bg-[var(--surface-panel)]/80 px-3 py-2.5 backdrop-blur-md">
          <details className="relative">
            <summary className="hud-control list-none">Voice &amp; search settings</summary>
          <div className="absolute left-0 top-full z-50 mt-3 flex w-[min(320px,calc(100vw-48px))] flex-wrap items-center gap-2 rounded-2xl border border-sky-400/40 bg-[var(--surface-base)] p-3 shadow-2xl">
            <ScreenAwakeControl />
            <button type="button" aria-pressed={conversationEnabled} onClick={() => {
              const enabled = !conversationEnabled; setConversationEnabled(enabled);
              if (!enabled) endConversation();
              prepareVoice();
              try { localStorage.setItem("jarvis-conversation", String(enabled)); } catch {}
            }} className="hud-control"><MessageCircle className="h-3.5 w-3.5" />Conversation {conversationEnabled ? "ON" : "OFF"}</button>
            <button type="button" aria-pressed={research} onClick={() => setResearch((value) => !value)} className="hud-control" title="Research answers inside Jarvis using Google Search. Provider quota applies."><Globe className="h-3.5 w-3.5" />Live search {research ? "ON" : "AUTO"}</button>
            <button
              type="button"
              onClick={() => {
                prepareVoice();
                const enabled = !wakeWordEnabled;
                setWakeWordEnabled(enabled);
                try { localStorage.setItem(WAKE_STORAGE_KEY, String(enabled)); } catch { /* Keep the choice for this session. */ }
              }}
              disabled={!speechSupported}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer disabled:opacity-40 ${
                wakeWordEnabled
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-[0_0_16px_var(--theme-glow)]"
                  : "border-sky-500/30 bg-sky-950/40 text-sky-300 hover:border-sky-400/50"
              }`}
            >
              <Ear className="h-3.5 w-3.5" />
              <span>&quot;Hey Jarvis&quot; {wakeWordEnabled ? "ON" : "OFF"}</span>
            </button>

            <select
              value={speechLang}
              onChange={(e) => setSpeechLang(e.target.value)}
              aria-label="Speech Recognition Language"
              className="rounded-full border border-sky-500/30 bg-[var(--surface-base)] px-3 py-1.5 text-xs text-sky-200 focus:border-cyan-400 focus:outline-none"
            >
              <option value="en-IN">English / Hinglish (IN)</option>
              <option value="en-US">English (US)</option>
              <option value="hi-IN">Hindi (IN)</option>
            </select>

            <select
              value={fastVoice || !status?.ownerAllowed ? "fast" : "natural"}
              aria-label="Reply voice"
              title="Free device voice prefers a male voice with a deeper tone. Available voices depend on your phone or computer."
              onChange={(event) => {
                const enabled = event.target.value === "fast";
                stopSpeaking();
                prepareVoice();
                setFastVoice(enabled);
                try { localStorage.setItem("jarvis-voice-mode-v2", enabled ? "fast" : "natural"); } catch { /* Keep the choice for this session. */ }
              }}
              className="rounded-full border border-sky-500/30 bg-[var(--surface-base)] px-3 py-1.5 text-xs text-sky-200 focus:border-cyan-400 focus:outline-none"
            >
              <option value="fast">Free voice (device)</option>
              <option value="natural" disabled={!status?.ownerAllowed}>ElevenLabs voice (sign-in + API credits)</option>
            </select>

            <button
              type="button"
              aria-label={autoSpeak ? "Mute Jarvis replies" : "Enable spoken replies"}
              onClick={() => { if (autoSpeak) stopSpeaking(); setAutoSpeak((v) => !v); }}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                autoSpeak
                  ? "border-sky-400/50 bg-sky-500/15 text-cyan-100"
                  : "border-sky-500/25 bg-sky-950/40 text-sky-400"
              }`}
            >
              {autoSpeak ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Voice</span>
            </button>
          </div>
          </details>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenMorningBrief}
              className="flex items-center gap-1.5 rounded-full border border-cyan-400/45 bg-gradient-to-r from-sky-600/30 to-cyan-500/30 px-3 py-1.5 text-xs font-semibold text-cyan-100 shadow-[0_0_16px_var(--theme-glow)] hover:from-sky-600/45 hover:to-cyan-500/45 cursor-pointer"
            >
              <Sunrise className="h-3.5 w-3.5 text-cyan-300" />
              <span>Morning Brief</span>
            </button>

            <button
              type="button"
              onClick={() => setMeetingOpen(true)}
              className="flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 cursor-pointer"
            >
              <NotebookPen className="h-3.5 w-3.5 text-sky-300" />
              <span>Meeting Mode</span>
            </button>
          </div>
        </div>

        {wakeWordEnabled && (
          <p className="mt-3 text-center text-[11px] text-sky-300" role="status">
            {isWakeReady ? 'Listening for "Hey Jarvis"' : isThinking || isSpeaking ? "Wake listening resumes after this reply." : '"Hey Jarvis" stays on while this screen is open. Tap the microphone once if permission is needed.'}
          </p>
        )}

        <div className="mt-4 grid items-start gap-5 lg:grid-cols-[0.85fr_1.15fr]">
        <section className="core-panel my-2 flex flex-col items-center justify-center rounded-3xl border border-sky-500/20 px-3 pb-6">
          <div className="mt-4 flex w-full justify-between px-3 font-mono text-[9px] uppercase tracking-[0.2em] text-sky-400"><span>Voice interface</span><span>{coreState}</span></div>
          <JarvisCore
            state={coreState}
            audioLevel={audioLevel}
            onClick={startDirectListening}
          />

          {/* Live interim speech caption */}
          <div className="min-h-[24px] px-4 text-center">
            {interimTranscript ? (
              <p className="font-mono text-xs text-cyan-200 animate-pulse">
                &ldquo;{interimTranscript}&rdquo;
              </p>
            ) : voiceError ? (
              <p className="text-xs text-sky-300">{voiceError}</p>
            ) : !speechSupported ? (
              <p className="text-[11px] text-sky-400/80">
                Web Speech API works best in Chrome/Edge/Safari. You can type below anytime.
              </p>
            ) : null}
          </div>
          <p className="mt-3 max-w-xs text-center text-[11px] leading-relaxed text-sky-300">{conversationEnabled && wakeWordEnabled ? 'After each reply, speak naturally within 20 seconds. Short pauses are okay. Say “stop listening” to return to standby.' : 'Tap the microphone or say “Hey Jarvis” to begin.'}</p>

          {/* Big Mic Button */}
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={startDirectListening}
              disabled={!speechSupported}
              className={`group relative flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-full border-2 transition-all cursor-pointer disabled:opacity-40 ${
                isListening
                  ? "border-cyan-200 bg-gradient-to-br from-cyan-400 to-blue-600 text-white shadow-[0_0_40px_var(--theme-glow)] scale-105"
                  : "border-cyan-400/60 bg-gradient-to-br from-sky-600/80 to-blue-800/85 text-cyan-100 shadow-[0_0_28px_var(--theme-glow)] hover:border-cyan-300 hover:shadow-[0_0_36px_var(--theme-glow)] hover:scale-105"
              }`}
              aria-label={isListening ? "Stop Listening" : "Tap to Speak"}
            >
              {isListening ? (
                <MicOff className="h-7 w-7 sm:h-8 sm:w-8" />
              ) : (
                <Mic className="h-7 w-7 sm:h-8 sm:w-8" />
              )}
            </button>

            {isSpeaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="flex h-11 items-center gap-1.5 rounded-full border border-cyan-400/50 bg-sky-950/80 px-4 text-xs font-medium text-cyan-100 hover:bg-sky-900 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop Audio</span>
              </button>
            )}
          </div>

          {/* Text command input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(inputText);
            }}
            className="mt-4 flex w-full max-w-2xl items-center gap-2 rounded-full border border-sky-500/30 bg-[var(--surface-panel)]/90 px-4 py-2 shadow-[0_0_25px_var(--theme-glow)] focus-within:border-cyan-400/70"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder='Speak or type... e.g. "Meeting kal 4 baje set karo" or "Hey Jarvis"'
              aria-label="Message Jarvis"
              maxLength={12000}
              className="min-w-0 flex-1 bg-transparent text-sm text-sky-50 placeholder:text-sky-400/50 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isThinking}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-500 text-white hover:bg-cyan-400 hover:text-slate-950 disabled:opacity-35 transition-colors cursor-pointer"
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </section>

        {/* Chat History Below */}
        <section className="flex min-h-[500px] min-w-0 flex-col rounded-2xl border border-sky-500/20 bg-[var(--surface-base)]/80 backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-sky-500/15 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-300">
                Neural Comms Log ({memories.length} memories active)
              </span>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                disabled={isThinking}
                className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] text-sky-400 hover:bg-sky-500/10 hover:text-cyan-200 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[640px]" role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions">
            {messages.length === 0 ? (
              <div className="py-8 text-center">
                <p className="font-mono text-xs text-cyan-300/90">
                  &ldquo;At your service, Boss. Tap the core or say Hey Jarvis.&rdquo;
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {[
                    "Hey Jarvis, aaj ka schedule kya hai?",
                    "Meeting kal 4 baje set karo",
                    "Give me my morning brief",
                    "Remember my main goal is 100k YouTube subs",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="rounded-full border border-sky-500/30 bg-sky-950/50 px-3 py-1 text-[11px] text-sky-200 hover:border-cyan-400/60 hover:bg-sky-900/50 cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "border border-cyan-400/35 bg-sky-500/20 text-cyan-50"
                        : "border border-sky-500/25 bg-[var(--surface-raised)]/95 text-sky-100"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-3">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                        {msg.role === "user" ? "Boss" : "J.A.R.V.I.S."}
                      </span>
                      {msg.role === "assistant" && (
                        <button
                          type="button"
                          onClick={() => void speak(msg.content)}
                          className="text-sky-400 hover:text-cyan-200 cursor-pointer"
                          title="Replay with Jarvis voice"
                        >
                          <Volume2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <p className="whitespace-pre-line break-words">{msg.content}</p>
                    {!!msg.sources?.length && <div className="mt-3 border-t border-sky-500/20 pt-2"><p className="mb-2 font-mono text-[10px] uppercase text-cyan-300">Sources</p><div className="flex flex-wrap gap-2">{msg.sources.filter((source) => /^https:\/\//i.test(source.uri)).map((source, index) => <a key={source.uri} href={source.uri} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-sky-500/30 px-2 py-1 text-xs text-cyan-200 underline">{index + 1}. {source.title}</a>)}</div></div>}
                    {msg.searchSuggestions && <iframe title="Google Search suggestions" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={msg.searchSuggestions} className="mt-2 h-28 w-full rounded-lg border-0 bg-white" />}

                    {msg.memoriesSaved && msg.memoriesSaved.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 border-t border-sky-500/20 pt-2">
                        {msg.memoriesSaved.map((mem, idx) => (
                          <span
                            key={idx}
                            className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-200"
                          >
                            + Memory: {mem}
                          </span>
                        ))}
                      </div>
                    )}

                    {msg.actionResult && (
                      <div className="mt-2.5 rounded-xl border border-cyan-400/35 bg-[var(--surface-base)] p-2.5 text-xs">
                        {msg.actionResult.event && <p className="mb-2 whitespace-pre-line">{msg.actionResult.event.title}{"\n"}{msg.actionResult.event.startIso} → {msg.actionResult.event.endIso}{"\n"}{msg.actionResult.event.timeZone}</p>}
                        {msg.actionResult.approvalToken && <ActionApproval token={msg.actionResult.approvalToken} />}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium text-cyan-200">
                            <CalendarCheck className="h-3.5 w-3.5" />
                            {msg.actionResult.message}
                          </span>
                          {msg.actionResult.authUrl && (
                            <a
                              href={msg.actionResult.authUrl}
                              className="shrink-0 rounded-full bg-sky-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-cyan-400 hover:text-slate-950"
                            >
                              Authorize
                            </a>
                          )}
                          {msg.actionResult.event?.htmlLink && (
                            <a
                              href={msg.actionResult.event.htmlLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 text-[11px] text-cyan-300 underline"
                            >
                              Open
                            </a>
                          )}
                          {msg.actionResult.type === "youtube_hint" && (
                            <Link
                              href="/workspace"
                              className="shrink-0 rounded-full bg-sky-500/25 px-3 py-1 text-[11px] text-cyan-200 hover:bg-sky-500/40"
                            >
                              Workspace
                            </Link>
                          )}
                          {msg.actionResult.type === "open_url" &&
                            msg.actionResult.url && (
                              <ExternalLaunchLinks url={msg.actionResult.url} label={msg.actionResult.label} />
                            )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {isThinking && (
              <div className="flex items-center gap-2 font-mono text-xs text-cyan-300">
                <span className="h-2 w-2 rounded-full bg-cyan-400 animate-ping" />
                <span>J.A.R.V.I.S. is thinking...</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
          {messages.at(-1)?.role === "assistant" && !isThinking && <div className="flex flex-wrap gap-2 border-t border-sky-500/15 p-3">{["Tell me more", "Give me next steps", "Explain it simply"].map((prompt) => <button key={prompt} type="button" onClick={() => void sendMessage(prompt)} className="hud-control text-[11px]">{prompt}</button>)}</div>}
        </section>
        </div>
      </main>

      <MorningBriefModal
        open={briefOpen}
        loading={briefLoading}
        error={briefError}
        data={briefData}
        onClose={() => setBriefOpen(false)}
        onRefresh={handleOpenMorningBrief}
        onSpeak={(script) => void speak(script)}
      />

      <MeetingModeModal
        open={meetingOpen}
        lang={speechLang}
        memories={memories}
        onClose={() => setMeetingOpen(false)}
        onMemoriesSaved={(saved) => {
          const merged = mergeClientMemories(saved, memories);
          setMemories(merged);
          saveLocalMemories(merged);
        }}
        onSpeak={(recap) => void speak(recap)}
      />
    </div>
  );
}
