"use client";

import { useState } from "react";
import { ActionApproval } from "@/components/ActionApproval";
import type { InboxTriageItem, MailItem } from "@/lib/gmail";
import type { PendingEmailAction } from "@/lib/types";

export function GmailPanel({
  hasReadAccess = false,
  hasSendAccess = false,
}: {
  hasReadAccess?: boolean;
  hasSendAccess?: boolean;
}) {
  const [query, setQuery] = useState("in:inbox");
  const [messages, setMessages] = useState<MailItem[]>([]);
  const [triage, setTriage] = useState<InboxTriageItem[]>([]);
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionUrl, setActionUrl] = useState("");

  // Draft / Approval-gated Send state
  const [composeOpen, setComposeOpen] = useState(false);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sendApprovalToken, setSendApprovalToken] = useState("");
  const [pendingDraft, setPendingDraft] = useState<PendingEmailAction | null>(null);

  const load = async (threadId?: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setActionUrl("");
    try {
      const response = await fetch(
        threadId
          ? "/api/google/gmail"
          : `/api/google/gmail?q=${encodeURIComponent(query)}`,
        threadId
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ threadId }),
            }
          : { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok) {
        if (
          data.actionUrl === "/api/auth/google?mode=gmail" ||
          data.actionUrl === "/api/auth/google?mode=gmail_send" ||
          data.actionUrl ===
            "https://console.cloud.google.com/apis/library/gmail.googleapis.com"
        ) {
          setActionUrl(data.actionUrl);
        }
        throw new Error(data.error || "Gmail request failed.");
      }
      if (threadId) setSummary(data.summary);
      else {
        setMessages(data.messages || []);
        setTriage([]);
        setSummary("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gmail unavailable.");
    } finally {
      setBusy(false);
    }
  };

  const scanTriage = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setActionUrl("");
    try {
      const response = await fetch("/api/google/gmail?mode=triage", {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.actionUrl) setActionUrl(data.actionUrl);
        throw new Error(data.error || "Gmail triage failed.");
      }
      setTriage(data.triage || []);
      setMessages([]);
      setNotice(
        `Scanned inbox: ${data.importantCount || 0} important, ${data.unansweredCount || 0} likely unanswered.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gmail triage unavailable.");
    } finally {
      setBusy(false);
    }
  };

  const submitEmailAction = async (action: "draft" | "propose_send") => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setSendApprovalToken("");
    setPendingDraft(null);
    setActionUrl("");
    try {
      const response = await fetch("/api/google/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, to, subject, body }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.actionUrl) setActionUrl(data.actionUrl);
        throw new Error(data.error || "Email request failed.");
      }
      if (action === "draft") {
        setNotice(data.message || "Draft saved to Gmail.");
      } else {
        setSendApprovalToken(data.approvalToken || "");
        setPendingDraft(data.emailDraft || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email action failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-sky-500/30 bg-[var(--surface-panel)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg text-cyan-100">Gmail · Triage, Drafts &amp; Approved Send</h2>
        <div className="flex flex-wrap gap-2">
          <a href="/api/auth/google?mode=gmail" className="hud-control">
            Connect Gmail read-only
          </a>
          <a href="/api/auth/google?mode=gmail_send" className="hud-control">
            {hasSendAccess ? "Gmail send linked" : "Enable Draft/Send scope"}
          </a>
        </div>
      </div>

      <p className="text-xs text-sky-300">
        {hasReadAccess ? "Gmail read permission granted. " : "Gmail read permission not granted yet. "}
        {hasSendAccess
          ? "Draft & send permissions granted—sending always waits for your explicit approval."
          : "Read-only by default. Grant Draft/Send scope only if you want Jarvis to save drafts or send approved emails."}
      </p>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <input
          aria-label="Search Gmail"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={300}
          placeholder="in:inbox or from:name@example.com"
          className="min-w-[200px] flex-1 rounded-xl border border-sky-500/30 bg-[var(--surface-base)] p-3 text-sm"
        />
        <button disabled={busy} className="hud-control">
          {busy ? "Loading…" : "Read inbox"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void scanTriage()}
          className="hud-control"
        >
          Find unanswered
        </button>
        <button
          type="button"
          onClick={() => setComposeOpen((v) => !v)}
          className="hud-control"
        >
          {composeOpen ? "Hide compose" : "Compose / Draft"}
        </button>
      </form>

      {composeOpen && (
        <div className="space-y-3 rounded-xl border border-cyan-400/30 bg-[var(--surface-base)]/80 p-4">
          <input
            type="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="Recipient email (e.g. name@example.com)"
            className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-panel)] p-2.5 text-sm"
          />
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={240}
            placeholder="Subject"
            className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-panel)] p-2.5 text-sm"
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            maxLength={20000}
            placeholder="Message body..."
            className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-panel)] p-2.5 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !to.trim() || !subject.trim() || !body.trim()}
              onClick={() => void submitEmailAction("draft")}
              className="hud-control disabled:opacity-40"
            >
              Save Gmail Draft
            </button>
            <button
              type="button"
              disabled={busy || !to.trim() || !subject.trim() || !body.trim()}
              onClick={() => void submitEmailAction("propose_send")}
              className="hud-control border-cyan-400/50 bg-sky-500/20 disabled:opacity-40"
            >
              Review before sending
            </button>
          </div>
          {sendApprovalToken && pendingDraft && (
            <div className="rounded-xl border border-cyan-400/40 bg-sky-500/10 p-3 text-xs">
              <p className="font-semibold text-cyan-100">
                To: {pendingDraft.to} · Subject: {pendingDraft.subject}
              </p>
              <p className="mt-1 whitespace-pre-line text-sky-200">
                {pendingDraft.body}
              </p>
              <ActionApproval
                key={sendApprovalToken}
                token={sendApprovalToken}
                label={`Send email to ${pendingDraft.to}`}
                onComplete={() => {
                  setSendApprovalToken("");
                  setPendingDraft(null);
                  setTo("");
                  setSubject("");
                  setBody("");
                  setComposeOpen(false);
                }}
                onCancel={() => {
                  setSendApprovalToken("");
                  setPendingDraft(null);
                }}
              />
            </div>
          )}
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-xl border border-cyan-400/30 bg-sky-500/10 p-3 text-xs text-cyan-100">
          {notice}
        </p>
      )}

      {error && (
        <div role="alert" className="space-y-2 text-sm text-amber-200">
          <p>{error}</p>
          {actionUrl && (
            <a
              className="hud-control inline-block"
              href={actionUrl}
              {...(actionUrl.startsWith("https:")
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
            >
              {actionUrl.startsWith("https:")
                ? "Open Gmail API settings"
                : "Grant Gmail permission"}
            </a>
          )}
        </div>
      )}

      {triage.length > 0 && (
        <div className="space-y-2">
          {triage.map((item) => (
            <article
              key={item.id}
              className="space-y-1.5 rounded-xl border border-sky-500/20 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-cyan-100">{item.subject}</p>
                <div className="flex gap-1.5 font-mono text-[10px] uppercase">
                  {item.important && (
                    <span className="rounded-full border border-cyan-400/40 px-2 py-0.5 text-cyan-200">
                      Important
                    </span>
                  )}
                  {item.likelyUnanswered && (
                    <span className="rounded-full border border-amber-400/40 px-2 py-0.5 text-amber-200">
                      Unanswered / Action
                    </span>
                  )}
                </div>
              </div>
              <p className="break-words text-xs text-sky-400">
                {item.from} · {item.date}
              </p>
              <p className="text-xs leading-relaxed text-sky-200">{item.snippet}</p>
              <button
                disabled={busy}
                type="button"
                className="hud-control"
                onClick={() => void load(item.threadId)}
              >
                Summarize thread
              </button>
            </article>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {messages.map((mail) => (
          <article
            key={mail.id}
            className="space-y-2 rounded-xl border border-sky-500/20 p-3"
          >
            <p className="text-sm font-medium text-cyan-100">{mail.subject}</p>
            <p className="break-words text-xs text-sky-400">
              {mail.from} · {mail.date}
            </p>
            <p className="text-xs leading-relaxed text-sky-200">{mail.snippet}</p>
            <button
              disabled={busy}
              type="button"
              className="hud-control"
              onClick={() => void load(mail.threadId)}
            >
              Summarize thread
            </button>
          </article>
        ))}
      </div>

      {summary && (
        <div
          role="status"
          className="whitespace-pre-line rounded-xl bg-sky-500/10 p-4 text-sm leading-relaxed text-sky-100"
        >
          {summary}
        </div>
      )}
    </section>
  );
}
