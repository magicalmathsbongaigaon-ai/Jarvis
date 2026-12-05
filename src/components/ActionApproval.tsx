"use client";

import { useEffect, useId, useRef, useState } from "react";

export function ActionApproval({
  token,
  label,
  onComplete,
  onCancel,
}: {
  token: string;
  label?: string;
  onComplete?: () => void;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const lock = useRef(false);
  const executionId = useId();

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("jarvis-execution", {
        detail: {
          id: executionId,
          busy,
          label: label || "Executing approved action.",
        },
      })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent("jarvis-execution", {
          detail: { id: executionId, busy: false },
        })
      );
    };
  }, [busy, executionId, label]);

  const approve = async () => {
    if (lock.current || done || cancelled) return;
    lock.current = true;
    setBusy(true);
    try {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, approved: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Action failed.");
      setDone(true);
      setMessage(data.message);
      onComplete?.();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  const reject = async () => {
    if (lock.current || done || cancelled) return;
    lock.current = true;
    setBusy(true);
    try {
      await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, approved: false, rejected: true }),
      }).catch(() => {});
      setCancelled(true);
      setMessage("Cancelled. Nothing was submitted.");
      onCancel?.();
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  return (
    <div className="mt-3 space-y-2">
      {!done && !cancelled && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="hud-control border-cyan-400/60 bg-cyan-500/20 font-semibold"
            disabled={busy}
            onClick={() => void approve()}
          >
            {busy ? "Executing approved action…" : "Approve & Execute"}
          </button>
          <button
            type="button"
            className="hud-control"
            disabled={busy}
            onClick={() => void reject()}
          >
            Reject / Cancel
          </button>
        </div>
      )}
      <p role="status" className="text-xs text-cyan-200">
        {cancelled
          ? "Cancelled. Nothing was submitted."
          : message ||
            "Review the exact details above. This action waits for your explicit approval; the preview expires after 10 minutes."}
      </p>
    </div>
  );
}
