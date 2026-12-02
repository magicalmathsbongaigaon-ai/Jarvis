"use client";
import { useEffect, useId, useRef, useState } from "react";
export function ActionApproval({ token, onComplete, onCancel }: { token: string; onComplete?: () => void; onCancel?: () => void }) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [done, setDone] = useState(false), [cancelled, setCancelled] = useState(false);
  const lock = useRef(false);
  const executionId = useId();
  useEffect(() => { window.dispatchEvent(new CustomEvent("jarvis-execution", { detail: { id: executionId, busy } })); return () => { window.dispatchEvent(new CustomEvent("jarvis-execution", { detail: { id: executionId, busy: false } })); }; }, [busy, executionId]);
  const approve = async () => { if (lock.current || done) return; lock.current = true; setBusy(true); try { const response = await fetch("/api/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, approved: true }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Action failed."); setDone(true); setMessage(data.message); onComplete?.(); } catch (err) { setMessage(err instanceof Error ? err.message : "Action failed."); } finally { setBusy(false); lock.current = false; } };
  return <div className="mt-3 space-y-2">{!done && !cancelled && <div className="flex flex-wrap gap-2"><button type="button" className="hud-control" disabled={busy} onClick={() => void approve()}>{busy ? "Executing approved action…" : "Approve this action"}</button><button type="button" className="hud-control" disabled={busy} onClick={() => { setCancelled(true); onCancel?.(); }}>Cancel</button></div>}<p role="status" className="text-xs text-cyan-200">{cancelled ? "Cancelled. Nothing was submitted." : message || "Review the exact details above. This action waits for your approval; the preview expires after 10 minutes."}</p></div>;
}
