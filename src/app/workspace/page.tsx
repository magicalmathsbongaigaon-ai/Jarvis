"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  MessageSquare,
  PlusCircle,
  Send,
  Shield,
  Sparkles,
  PlaySquare,
} from "lucide-react";
import { TopHudNav } from "@/components/TopHudNav";
import { ActionApproval } from "@/components/ActionApproval";
import { GmailPanel } from "@/components/GmailPanel";
import { loadLocalMemories } from "@/lib/client-storage";
import type {
  AppStatusResponse,
  CalendarConflict,
  CalendarEventItem,
  CommentReplyDraft,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/lib/types";

interface VideoIdea {
  title: string;
  hook: string;
  angle: string;
}

export default function WorkspacePage() {
  const [status, setStatus] = useState<AppStatusResponse | null>(null);
  const [oauthBanner, setOauthBanner] = useState<string | null>(null);

  // Calendar state
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [conflicts, setConflicts] = useState<CalendarConflict[]>([]);
  const [suggestedSlots, setSuggestedSlots] = useState<
    Array<{ startIso: string; endIso: string }>
  >([]);
  const [calLoading, setCalLoading] = useState(false);
  const [calError, setCalError] = useState<string | null>(null);
  const [quickEventPrompt, setQuickEventPrompt] = useState("");
  const [creatingEvent, setCreatingEvent] = useState(false);
  const [eventMessage, setEventMessage] = useState<string | null>(null);
  const [eventApproval, setEventApproval] = useState<string | null>(null);

  // YouTube state
  const [channel, setChannel] = useState<YouTubeChannelStats | null>(null);
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [comments, setComments] = useState<YouTubeCommentItem[]>([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);

  const [suggestLoading, setSuggestLoading] = useState(false);
  const [videoIdeas, setVideoIdeas] = useState<VideoIdea[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<CommentReplyDraft[]>([]);
  const [postingId, setPostingId] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    const tz =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

    setCalLoading(true);
    setCalError(null);
    fetch(`/api/google/calendar?tz=${encodeURIComponent(tz)}&days=7`)
      .then(async (r) => {
        const d = (await r.json()) as {
          events?: CalendarEventItem[];
          conflicts?: CalendarConflict[];
          suggestedSlots?: Array<{ startIso: string; endIso: string }>;
          error?: string;
        };
        if (!r.ok) throw new Error(d.error || "Calendar error");
        setEvents(d.events || []);
        setConflicts(d.conflicts || []);
        setSuggestedSlots(d.suggestedSlots || []);
      })
      .catch((e) => setCalError(e instanceof Error ? e.message : "Error"))
      .finally(() => setCalLoading(false));

    setYtLoading(true);
    setYtError(null);
    fetch("/api/google/youtube")
      .then(async (r) => {
        const d = (await r.json()) as {
          channel?: YouTubeChannelStats | null;
          videos?: YouTubeVideoItem[];
          comments?: YouTubeCommentItem[];
          error?: string;
        };
        if (!r.ok) throw new Error(d.error || "YouTube error");
        setChannel(d.channel || null);
        setVideos(d.videos || []);
        setComments(d.comments || []);
      })
      .catch((e) => setYtError(e instanceof Error ? e.message : "Error"))
      .finally(() => setYtLoading(false));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    const connected = params.get("connected");
    queueMicrotask(() => {
      if (err) {
        setOauthBanner(`Google OAuth notice: ${err}`);
      } else if (params.get("gmail") === "permission_missing") {
        setOauthBanner("Google connected, but Gmail permission was not granted. Reconnect Gmail and select read access on the consent screen.");
      } else if (connected) {
        setOauthBanner("Google account linked successfully, Boss.");
      }
    });

    fetch("/api/status")
      .then((r) => r.json())
      .then((d: AppStatusResponse) => {
        setStatus(d);
        if (d.google.connected) {
          void loadWorkspaceData();
        }
      })
      .catch(() => {});
  }, [loadWorkspaceData]);

  const handleDisconnect = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setChannel(null);
    setVideos([]);
    setComments([]);
    setEvents([]);
    const res = await fetch("/api/status");
    setStatus((await res.json()) as AppStatusResponse);
  };

  const handleCreateQuickEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickEventPrompt.trim()) return;
    setCreatingEvent(true);
    setEventMessage(null);
    setEventApproval(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/google/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: quickEventPrompt.trim(),
          timezone: tz,
          clientNowIso: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as {
        approvalToken?: string;
        proposal?: { title: string; startIso: string; endIso: string };
        created?: { summary: string };
        error?: string;
        needsWriteScope?: boolean;
        authUrl?: string;
      };
      if (!res.ok) {
        if (data.needsWriteScope && data.authUrl) {
          setEventMessage(
            "Read-only mode active. Click 'Grant Write Access' above to create Calendar events."
          );
        } else {
          setEventMessage(data.error || "Failed to create event");
        }
        return;
      }
      setEventMessage(`Review “${data.proposal?.title}”: ${data.proposal?.startIso} → ${data.proposal?.endIso}`);
      setEventApproval(data.approvalToken || null);
      setQuickEventPrompt("");
      void loadWorkspaceData();
    } finally {
      setCreatingEvent(false);
    }
  };

  const handleGenerateYouTubeInsights = async () => {
    setSuggestLoading(true);
    setYtError(null);
    try {
      const res = await fetch("/api/google/youtube/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memories: loadLocalMemories() }),
      });
      const data = (await res.json()) as {
        videoIdeas?: VideoIdea[];
        commentDrafts?: CommentReplyDraft[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate insights");
      }
      setVideoIdeas(data.videoIdeas || []);
      setReplyDrafts(data.commentDrafts || []);
    } catch (err) {
      setYtError(err instanceof Error ? err.message : "Insights failed");
    } finally {
      setSuggestLoading(false);
    }
  };

  const handleApproveAndPostReply = async (draft: CommentReplyDraft) => {
    setPostingId(draft.commentId);
    setYtError(null);
    try {
      const res = await fetch("/api/google/youtube/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commentId: draft.commentId,
          replyText: draft.draftReply,
          approved: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        approvalToken?: string;
        error?: string;
        needsWriteScope?: boolean;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not post reply");
      }
      setReplyDrafts((prev) =>
        prev.map((d) =>
          d.commentId === draft.commentId ? { ...d, approvalToken: data.approvalToken } : d
        )
      );
    } catch (err) {
      setYtError(err instanceof Error ? err.message : "Reply post failed");
    } finally {
      setPostingId(null);
    }
  };

  const handleCancelEventProposal = async (ev: CalendarEventItem) => {
    setEventMessage(null);
    setEventApproval(null);
    const res = await fetch(
      `/api/google/calendar?eventId=${encodeURIComponent(ev.id)}&title=${encodeURIComponent(ev.summary)}`,
      { method: "DELETE" }
    );
    const data = (await res.json()) as { approvalToken?: string; error?: string };
    if (!res.ok) {
      setCalError(data.error || "Could not prepare event cancellation.");
      return;
    }
    setEventMessage(`Confirm cancellation of "${ev.summary}"`);
    setEventApproval(data.approvalToken || null);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <TopHudNav status={status} />

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6">
        <GmailPanel
          hasReadAccess={Boolean(status?.hasGmailRead)}
          hasSendAccess={Boolean(status?.hasGmailSend)}
        />
        {eventApproval && <div className="rounded-xl border border-cyan-400/30 p-4"><p className="text-sm text-cyan-100">{eventMessage}</p><ActionApproval key={eventApproval} token={eventApproval} onCancel={() => setEventApproval(null)} onComplete={() => void loadWorkspaceData()} /></div>}
        {oauthBanner && (
          <div className="rounded-xl border border-cyan-400/40 bg-sky-500/15 px-4 py-2.5 text-xs text-cyan-100">
            {oauthBanner}
          </div>
        )}

        {/* Google OAuth Connection Panel */}
        <section className="rounded-2xl border border-sky-500/30 bg-[var(--surface-panel)]/90 p-5 shadow-[0_0_30px_var(--theme-glow)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/40 bg-sky-500/15 text-cyan-300">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-mono text-base font-bold tracking-[0.12em] text-cyan-200 uppercase">
                  Google Workspace Link
                </h1>
                <p className="text-xs text-sky-300/85">
                  {status?.google.connected
                    ? `Connected as ${status.google.name || status.google.email || "Google Account"}`
                    : "Start with Read-Only scopes for YouTube & Calendar, then grant Write access only when needed."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!status?.hasGoogleOAuthConfig ? (
                <span className="rounded-full border border-sky-500/30 bg-sky-950/60 px-3 py-1.5 font-mono text-[11px] text-sky-300">
                  Set GOOGLE_CLIENT_ID &amp; GOOGLE_CLIENT_SECRET in .env.local
                </span>
              ) : !status.google.connected ? (
                <a
                  href="/api/auth/google?mode=readonly&next=/workspace"
                  className="rounded-full bg-gradient-to-r from-sky-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-[0_0_20px_var(--theme-glow)] hover:brightness-110"
                >
                  Connect Google (Read-Only First)
                </a>
              ) : (
                <>
                  {(!status.google.hasCalendarWrite ||
                    !status.google.hasYouTubeWrite) && (
                    <a
                      href="/api/auth/google?mode=write&next=/workspace"
                      className="rounded-full border border-cyan-400/50 bg-cyan-500/15 px-3.5 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                    >
                      Grant Write Access (Create Events &amp; Post Replies)
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-950/50 px-3 py-1.5 text-xs text-sky-300 hover:text-white cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {status?.google.connected && (
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] text-cyan-200">
                Calendar Read: {status.google.hasCalendarRead ? "ACTIVE" : "OFF"}
              </span>
              <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] text-cyan-200">
                Calendar Write: {status.google.hasCalendarWrite ? "ACTIVE" : "READ-ONLY"}
              </span>
              <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] text-cyan-200">
                YouTube Read: {status.google.hasYouTubeRead ? "ACTIVE" : "OFF"}
              </span>
              <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] text-cyan-200">
                YouTube Replies: {status.google.hasYouTubeWrite ? "ACTIVE" : "READ-ONLY"}
              </span>
            </div>
          )}
        </section>

        {status?.google.connected && (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Google Calendar Section */}
            <section className="flex flex-col gap-4 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-mono text-sm font-bold tracking-[0.14em] text-cyan-200 uppercase">
                  <Calendar className="h-4 w-4 text-cyan-400" />
                  <span>Upcoming Meetings (7 Days)</span>
                </h2>
                {calLoading && (
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                )}
              </div>

              <form onSubmit={handleCreateQuickEvent} className="flex gap-2">
                <input
                  type="text"
                  value={quickEventPrompt}
                  onChange={(e) => setQuickEventPrompt(e.target.value)}
                  placeholder='e.g. "meeting kal 4 baje set karo"'
                  className="flex-1 rounded-xl border border-sky-500/30 bg-[var(--surface-base)] px-3 py-2 text-xs text-sky-100 placeholder:text-sky-500/50 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={creatingEvent || !quickEventPrompt.trim()}
                  className="flex items-center gap-1 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-400 hover:text-slate-950 disabled:opacity-40 cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>{creatingEvent ? "Adding..." : "Schedule"}</span>
                </button>
              </form>

              {eventMessage && (
                <div className="rounded-xl border border-cyan-400/30 bg-sky-500/10 p-2.5 text-xs text-cyan-100">
                  {eventMessage}
                </div>
              )}

              {calError && (
                <div className="rounded-xl border border-blue-400/35 bg-blue-950/40 p-3 text-xs text-sky-200">
                  {calError}
                </div>
              )}

              {conflicts.length > 0 && (
                <div className="rounded-xl border border-amber-400/40 bg-amber-950/30 p-3 text-xs text-amber-200">
                  {conflicts.length} scheduling conflict(s) detected: &ldquo;{conflicts[0].first.summary}&rdquo; overlaps &ldquo;{conflicts[0].second.summary}&rdquo;.
                </div>
              )}

              {suggestedSlots.length > 0 && (
                <div className="rounded-xl border border-sky-500/20 bg-[var(--surface-base)]/75 p-2.5 text-[11px] text-sky-300">
                  <span className="font-mono uppercase text-cyan-300">Open 30m slots: </span>
                  {suggestedSlots
                    .slice(0, 2)
                    .map((s) =>
                      new Date(s.startIso).toLocaleString([], {
                        weekday: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    )
                    .join(" · ")}
                </div>
              )}

              <div className="space-y-2.5">
                {events.length === 0 && !calLoading ? (
                  <p className="text-xs text-sky-400/80">
                    No meetings scheduled for the next 7 days, Boss.
                  </p>
                ) : (
                  events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/20 bg-[var(--surface-raised)]/90 p-3"
                    >
                      <div>
                        <div className="text-sm font-medium text-sky-50">
                          {ev.summary}
                        </div>
                        <div className="font-mono text-[11px] text-cyan-300/85">
                          {ev.allDay
                            ? "All Day"
                            : new Date(ev.start).toLocaleString([], {
                                weekday: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {status?.google.hasCalendarWrite && (
                          <button
                            type="button"
                            onClick={() => void handleCancelEventProposal(ev)}
                            className="rounded-lg border border-sky-500/30 px-2 py-1 text-[10px] text-sky-300 hover:border-red-400/60 hover:text-amber-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                        {ev.htmlLink && (
                          <a
                            href={ev.htmlLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sky-400 hover:text-cyan-200"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* YouTube Channel Stats & Videos */}
            <section className="flex flex-col gap-4 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]/85 p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-mono text-sm font-bold tracking-[0.14em] text-cyan-200 uppercase">
                  <PlaySquare className="h-4 w-4 text-cyan-400" />
                  <span>YouTube Command Center</span>
                </h2>
                <button
                  type="button"
                  onClick={handleGenerateYouTubeInsights}
                  disabled={suggestLoading || !channel}
                  className="flex items-center gap-1.5 rounded-full border border-cyan-400/50 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-sky-500/30 disabled:opacity-40 cursor-pointer"
                >
                  {suggestLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>Ideas &amp; Draft Replies</span>
                </button>
              </div>

              {ytLoading && (
                <div className="flex items-center gap-2 text-xs text-sky-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Loading YouTube telemetry...</span>
                </div>
              )}

              {ytError && (
                <div className="rounded-xl border border-blue-400/35 bg-blue-950/40 p-3 text-xs text-sky-200">
                  {ytError}
                </div>
              )}

              {channel && (
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-sky-500/25 bg-[var(--surface-raised)] p-3 text-center">
                    <div className="font-mono text-lg font-bold text-cyan-200">
                      {Number(channel.subscriberCount).toLocaleString()}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-sky-400">
                      Subscribers
                    </div>
                  </div>
                  <div className="rounded-xl border border-sky-500/25 bg-[var(--surface-raised)] p-3 text-center">
                    <div className="font-mono text-lg font-bold text-cyan-200">
                      {Number(channel.viewCount).toLocaleString()}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-sky-400">
                      Total Views
                    </div>
                  </div>
                  <div className="rounded-xl border border-sky-500/25 bg-[var(--surface-raised)] p-3 text-center">
                    <div className="font-mono text-lg font-bold text-cyan-200">
                      {Number(channel.videoCount).toLocaleString()}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-sky-400">
                      Videos
                    </div>
                  </div>
                </div>
              )}

              {videos.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-sky-400">
                    Latest Videos
                  </div>
                  {videos.slice(0, 4).map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/20 bg-[var(--surface-raised)]/80 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium text-sky-100">
                        {v.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-cyan-300">
                        {Number(v.viewCount).toLocaleString()} views
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {comments.length > 0 && replyDrafts.length === 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-sky-400">
                    Top Recent Comments ({comments.length})
                  </div>
                  {comments.slice(0, 3).map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-sky-500/20 bg-[var(--surface-raised)]/70 p-2.5 text-xs"
                    >
                      <div className="font-semibold text-cyan-200">
                        {c.authorName}
                      </div>
                      <p className="mt-0.5 text-sky-100/85 line-clamp-2">
                        {c.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* AI Video Ideas & Approval-Gated Comment Replies */}
        {(videoIdeas.length > 0 || replyDrafts.length > 0) && (
          <div className="grid gap-6 lg:grid-cols-2">
            {videoIdeas.length > 0 && (
              <section className="space-y-3 rounded-2xl border border-cyan-400/30 bg-[var(--surface-panel)]/90 p-5">
                <h3 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.15em] text-cyan-200">
                  <Sparkles className="h-4 w-4 text-cyan-400" />
                  <span>Suggested Video Ideas &amp; Titles</span>
                </h3>
                {videoIdeas.map((idea, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-sky-500/25 bg-[var(--surface-raised)] p-3.5"
                  >
                    <div className="text-sm font-semibold text-cyan-100">
                      {idea.title}
                    </div>
                    <p className="mt-1 text-xs text-sky-200/85">{idea.hook}</p>
                    <p className="mt-1 font-mono text-[10px] text-sky-400">
                      Angle: {idea.angle}
                    </p>
                  </div>
                ))}
              </section>
            )}

            {replyDrafts.length > 0 && (
              <section className="space-y-3 rounded-2xl border border-cyan-400/30 bg-[var(--surface-panel)]/90 p-5">
                <h3 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.15em] text-cyan-200">
                  <MessageSquare className="h-4 w-4 text-cyan-400" />
                  <span>Drafted Comment Replies (Requires Boss Approval)</span>
                </h3>
                {replyDrafts.map((draft) => (
                  <div
                    key={draft.commentId}
                    className="space-y-2 rounded-xl border border-sky-500/25 bg-[var(--surface-raised)] p-3.5"
                  >
                    <div className="text-[11px] text-sky-400">
                      <span className="font-semibold text-cyan-200">
                        {draft.originalAuthor}
                      </span>{" "}
                      on &ldquo;{draft.videoTitle}&rdquo;
                    </div>
                    <p className="text-xs italic text-sky-200/80">
                      &ldquo;{draft.originalComment}&rdquo;
                    </p>
                    <textarea
                      value={draft.draftReply}
                      disabled={draft.posted || Boolean(draft.approvalToken)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReplyDrafts((prev) =>
                          prev.map((d) =>
                            d.commentId === draft.commentId
                              ? { ...d, draftReply: val, approvalToken: undefined }
                              : d
                          )
                        );
                      }}
                      rows={2}
                      className="w-full rounded-lg border border-sky-500/30 bg-[var(--surface-base)] p-2 text-xs text-sky-100 focus:border-cyan-400 focus:outline-none disabled:opacity-60"
                    />
                    {draft.approvalToken && <ActionApproval key={draft.approvalToken} token={draft.approvalToken} onCancel={() => setReplyDrafts((previous) => previous.map((item) => item.commentId === draft.commentId ? { ...item, approvalToken: undefined } : item))} onComplete={() => setReplyDrafts((previous) => previous.map((item) => item.commentId === draft.commentId ? { ...item, posted: true } : item))} />}
                    <div className="flex justify-end">
                      {draft.posted ? (
                        <span className="flex items-center gap-1 font-mono text-xs text-cyan-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Posted!
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleApproveAndPostReply(draft)}
                          disabled={postingId !== null || Boolean(draft.approvalToken)}
                          className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-600 to-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="h-3 w-3" />
                          <span>
                            {postingId === draft.commentId
                              ? "Posting..."
                                : "Review before posting"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
