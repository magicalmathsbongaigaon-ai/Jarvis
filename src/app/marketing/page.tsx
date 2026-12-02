"use client";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { TopHudNav } from "@/components/TopHudNav";
import { ActionApproval } from "@/components/ActionApproval";
import type { BrandProfile, MarketingDraft, MarketingState } from "@/lib/marketing";
import type { InstagramConversation } from "@/lib/instagram";

type Preview = MarketingDraft & { imageUrl: string };
interface Dashboard extends Omit<MarketingState, "drafts"> { drafts: Preview[]; connection: { username: string; expires: number; canPublish: boolean; canReadMessages: boolean } | null; connectionError?: string; setup: { appConfigured: boolean; storageConfigured: boolean; callbackUrl: string; username: string } }
async function request(body?: Record<string, unknown>, inbox = false) {
  const response = await fetch(`/api/instagram${inbox ? "?view=inbox" : ""}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || "Marketing request failed."); return data;
}
function DraftCard({ draft, canPublish, onRefresh }: { draft: Preview; canPublish: boolean; onRefresh: () => Promise<void> }) {
  const [title, setTitle] = useState(draft.title), [subtitle, setSubtitle] = useState(draft.subtitle), [caption, setCaption] = useState(draft.caption);
  const [approval, setApproval] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const changed = title !== draft.title || subtitle !== draft.subtitle || caption !== draft.caption;
  const immutable = draft.status !== "draft" || Boolean(approval) || busy;
  async function action(mode: "edit" | "proposal") {
    if (lock.current) return; lock.current = true; setBusy(true); setError("");
    try { const data = await request({ mode, id: draft.id, revision: draft.revision, title, subtitle, caption }); if (mode === "proposal") setApproval(data.approvalToken); else await onRefresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Draft action failed."); }
    finally { setBusy(false); lock.current = false; }
  }
  return <article className="overflow-hidden rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)]">
    <div className="grid gap-5 p-4 md:grid-cols-2">
      <div className="space-y-3"><Image src={draft.imageUrl} alt={`Gamezone post preview: ${draft.title}`} width={1080} height={1080} unoptimized className="w-full rounded-xl" /><div className="flex flex-wrap justify-between gap-2 text-xs text-sky-300"><span>{draft.day} · {draft.angle}</span><strong>{draft.status.toUpperCase()}</strong></div><a href={draft.imageUrl} download={`ps-gamezone-${draft.day}.jpg`} className="hud-control inline-block">Download image</a></div>
      <div className="space-y-3"><p className="text-sm font-semibold text-cyan-100">Post to @{draft.brand.username} · Instagram feed</p>
        <label className="block space-y-1 text-xs text-sky-300"><span>Image headline</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={65} disabled={immutable} className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-base)] p-3 text-sm" /></label>
        <label className="block space-y-1 text-xs text-sky-300"><span>Image subtitle</span><input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={120} disabled={immutable} className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-base)] p-3 text-sm" /></label>
        <label className="block space-y-1 text-xs text-sky-300"><span>Caption · {caption.length}/2200</span><textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} rows={8} disabled={immutable} className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-base)] p-3 text-sm leading-relaxed" /></label>
        {draft.status === "draft" && !approval && <div className="flex flex-wrap gap-2"><button className="hud-control" disabled={busy || !changed} onClick={() => void action("edit")}>Save preview changes</button><button className="hud-control" disabled={busy || changed || !canPublish} onClick={() => void action("proposal")}>{busy ? "Preparing…" : "Review for publishing"}</button></div>}
        {changed && <p className="text-xs text-amber-200">Save changes before reviewing the updated image and caption.</p>}
        {!canPublish && draft.status === "draft" && <p className="text-xs text-sky-300">Connect Instagram with publishing access to publish. Downloads work without Instagram.</p>}
        {approval && <><p className="text-sm text-amber-100">Approve to publish this exact image and caption now to @{draft.brand.username}.</p><ActionApproval key={approval} token={approval} onCancel={() => setApproval("")} onComplete={() => void onRefresh().catch((err) => setError(String(err)))} /></>}
        {(error || draft.error) && <p role="alert" className="text-sm text-amber-200">{error || draft.error}</p>}
        {draft.status === "published" && <a href={`https://www.instagram.com/${draft.brand.username}/`} target="_blank" rel="noopener noreferrer" className="hud-control inline-block">View Instagram account</a>}
        {(draft.status === "publishing" || draft.status === "uncertain") && <p className="text-xs text-amber-200">Duplicate submission is blocked. Check your Instagram account before requesting a new post.</p>}
      </div>
    </div>
  </article>;
}
export default function MarketingPage() {
  const [data, setData] = useState<Dashboard | null>(null), [brand, setBrand] = useState<BrandProfile | null>(null), [daily, setDaily] = useState(false);
  const [wishes, setWishes] = useState(""), [notice, setNotice] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [conversations, setConversations] = useState<InstagramConversation[] | null>(null), [summary, setSummary] = useState("");
  const lock = useRef(false);
  const refresh = useCallback(async () => { const next = await request() as Dashboard; setData(next); setBrand(next.brand); setDaily(next.dailyEnabled); }, []);
  useEffect(() => {
    let cancelled = false;
    void request().then((next: Dashboard) => { if (!cancelled) { setData(next); setBrand(next.brand); setDaily(next.dailyEnabled); } }).catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : "Marketing unavailable."); });
    const result = new URLSearchParams(window.location.search).get("instagram");
    if (result) queueMicrotask(() => setNotice(result === "connected" ? "Instagram connected. Check publishing and DM permissions below." : `Instagram connection notice: ${result.replaceAll("_", " ")}. See setup below.`));
    return () => { cancelled = true; };
  }, []);
  async function run(mode: string) {
    if (lock.current) return; lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "inbox") { const result = await request(undefined, true); setConversations(result.conversations || []); setSummary(""); }
      else if (mode === "disconnect") { const response = await fetch("/api/auth/instagram", { method: "DELETE" }); const result = await response.json(); if (!response.ok) throw new Error(result.error); setConversations(null); setSummary(""); await refresh(); setNotice(result.message); }
      else if (mode === "refresh") await refresh();
      else { const result = await request({ mode, wishes, brand, dailyEnabled: daily }); if (mode === "summarize-inbox") setSummary(result.summary); else { await refresh(); setNotice(result.message || "Image and caption are ready. Review the preview before publishing."); } }
    } catch (err) { setError(err instanceof Error ? err.message : "Marketing request failed."); }
    finally { setBusy(false); lock.current = false; }
  }
  return <div className="min-h-screen"><TopHudNav /><main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
    <section className="space-y-4 rounded-2xl border border-sky-500/30 bg-[var(--surface-panel)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-mono text-xl text-cyan-100">INSTAGRAM MARKETING</h1><p className="mt-1 text-sm text-sky-300">Daily creative. Your approval. Your account.</p></div><button className="hud-control" disabled={busy} onClick={() => void run("refresh")}>Refresh</button></div>
      {notice && <p role="status" className="rounded-xl border border-sky-500/20 p-3 text-sm text-cyan-100">{notice}</p>}{error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {data && <><div className="flex flex-wrap items-center gap-3"><span className="text-sm text-cyan-100">{data.connection ? `Connected: @${data.connection.username}` : `Connect Instagram: ${data.setup.username}`}</span><a href="/api/auth/instagram" className="hud-control">{data.connection ? "Reconnect Instagram" : "Connect Instagram"}</a>{data.connection && <button className="hud-control" disabled={busy} onClick={() => void run("disconnect")}>Disconnect</button>}</div>
        {data.connection && <p className="text-xs text-sky-300">Publishing: {data.connection.canPublish ? "allowed" : "permission missing"} · DMs: {data.connection.canReadMessages ? "allowed" : "permission missing"} · Authorization expires {new Date(data.connection.expires).toLocaleDateString("en-IN")}</p>}
        {data.connectionError && <p className="text-sm text-amber-200">{data.connectionError}</p>}
        {(!data.setup.appConfigured || !data.setup.storageConfigured) && <div className="space-y-2 rounded-xl border border-amber-400/25 p-3 text-sm text-amber-100"><p>One-time setup required before account connection and cloud automation.</p><p>In Vercel, configure INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, SESSION_SECRET, CRON_SECRET and Upstash Redis. Keep secrets in Vercel, never in chat.</p><p className="break-all">In your Meta app, add Instagram API with Instagram Login and register this callback: {data.setup.callbackUrl}</p><a className="underline" href="https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login" target="_blank" rel="noopener noreferrer">Open official Instagram setup guide</a></div>}
      </>}
    </section>
    {brand && <section className="space-y-4 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)] p-5"><h2 className="text-lg text-cyan-100">Brand and daily plan</h2>
      <div className="grid gap-3 sm:grid-cols-2">{([ ["name", "Gamezone name", 80], ["username", "Instagram username", 30], ["bookingUrl", "Online booking URL", 250], ["address", "Address / location", 180] ] as const).map(([key, label, max]) => <label key={key} className="space-y-1 text-xs text-sky-300"><span>{label}</span><input value={brand[key]} maxLength={max} onChange={(e) => setBrand({ ...brand, [key]: e.target.value })} className="w-full rounded-xl border border-sky-500/25 bg-[var(--surface-base)] p-3 text-sm" /></label>)}</div>
      <label className="block space-y-1 text-xs text-sky-300"><span>Confirmed prices, offers and validity dates · remove expired offers</span><textarea rows={2} value={brand.offers} maxLength={1000} onChange={(e) => setBrand({ ...brand, offers: e.target.value })} className="w-full rounded-xl border border-sky-500/25 bg-[var(--surface-base)] p-3 text-sm" /></label>
      <label className="block space-y-1 text-xs text-sky-300"><span>Marketing wishes, tone and rules</span><textarea rows={3} value={brand.instructions} maxLength={1500} onChange={(e) => setBrand({ ...brand, instructions: e.target.value })} className="w-full rounded-xl border border-sky-500/25 bg-[var(--surface-base)] p-3 text-sm" /></label>
      <label className="flex items-center gap-3 text-sm text-cyan-100"><input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} />Prepare a daily draft around 1:00 PM IST</label><p className="text-xs leading-relaxed text-sky-300">Draft generation uses your Gemini quota and works with your laptop off. On Vercel Hobby, the daily job may arrive within the following hour. Posts wait for approval and publish when you approve. No approval means no post.</p>
      <button className="hud-control" disabled={busy} onClick={() => void run("settings")}>Save brand and daily settings</button>
      <div className="border-t border-sky-500/20 pt-4"><label className="block space-y-2 text-sm text-sky-200"><span>What should the next post promote?</span><textarea value={wishes} maxLength={1500} onChange={(e) => setWishes(e.target.value)} rows={2} placeholder="Invite friends for a PS5 session; use a fun Hinglish caption." className="w-full rounded-xl border border-sky-500/25 bg-[var(--surface-base)] p-3 text-sm" /></label><button className="hud-control mt-3" disabled={busy} onClick={() => void run("generate")}>{busy ? "Working…" : "Generate image + caption"}</button><p className="mt-2 text-xs text-sky-300">Creates an electric-blue branded graphic and a Gemini-written caption. Save brand changes first. Review all factual claims before publishing.</p></div>
    </section>}
    {data?.error && <p role="alert" className="text-sm text-amber-200">Last daily preparation: {data.error}</p>}
    <section className="space-y-4"><h2 className="font-mono text-lg text-cyan-100">POST PREVIEWS</h2>{data?.drafts.length === 0 && <p className="text-sm text-sky-300">Your first post preview will appear here.</p>}{data?.drafts.map((draft) => <DraftCard key={`${draft.id}-${draft.revision}-${draft.status}`} draft={draft} canPublish={Boolean(data.connection?.canPublish)} onRefresh={refresh} />)}</section>
    <section className="space-y-4 rounded-2xl border border-sky-500/25 bg-[var(--surface-panel)] p-5"><h2 className="text-lg text-cyan-100">Instagram DMs · read-only</h2><p className="text-xs text-sky-300">Read recent conversations Meta makes available. Jarvis does not send replies or mark messages as read. Say “Tell me my Instagram DMs” in Core for a spoken summary.</p><div className="flex flex-wrap gap-2"><button className="hud-control" disabled={busy || !data?.connection?.canReadMessages} onClick={() => void run("inbox")}>Read / refresh DMs</button><button className="hud-control" disabled={busy || !data?.connection?.canReadMessages} onClick={() => void run("summarize-inbox")}>Summarize recent DMs</button></div>
      {summary && <p className="whitespace-pre-line rounded-xl bg-sky-500/10 p-4 text-sm leading-relaxed text-sky-100">{summary}</p>}
      {conversations?.length === 0 && <p className="text-sm text-sky-300">No conversations returned. Check Instagram&apos;s message-access setting and the permissions granted to this app.</p>}
      {conversations?.map((thread) => <article key={thread.id} className="space-y-2 rounded-xl border border-sky-500/20 p-3"><h3 className="break-words text-sm text-cyan-100">{thread.participants?.data?.map((p) => p.username ? `@${p.username}` : "Instagram user").join(" · ") || "Instagram conversation"}</h3>{(thread.messages?.data || []).map((message) => <p key={message.id} className="whitespace-pre-wrap break-words text-sm text-sky-200"><span className="text-xs text-sky-400">{message.from?.username ? `@${message.from.username}` : "Instagram user"}{message.created_time ? ` · ${new Date(message.created_time).toLocaleString("en-IN")}` : ""}</span><br />{message.message || "[Attachment or unsupported message]"}</p>)}</article>)}
    </section>
  </main></div>;
}
