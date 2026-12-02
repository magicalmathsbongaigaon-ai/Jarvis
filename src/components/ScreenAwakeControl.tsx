"use client";

import { useEffect, useState } from "react";
import { Sun } from "lucide-react";

export function ScreenAwakeControl() {
  const [enabled, setEnabled] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let lock: WakeLockSentinel | null = null;
    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        if (!navigator.wakeLock) throw new Error("Screen awake is unavailable in this browser.");
        const next = await navigator.wakeLock.request("screen");
        if (cancelled) { await next.release(); return; }
        lock = next;
        setActive(true);
        setError("");
        next.addEventListener("release", () => { if (!cancelled) setActive(false); });
      } catch (err) {
        if (!cancelled) { setActive(false); setError(err instanceof Error ? err.message : "Screen awake could not start."); }
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", acquire); void lock?.release(); };
  }, [enabled]);
  return <div>
    <button type="button" className="hud-control" aria-pressed={enabled} onClick={() => { setActive(false); setError(""); setEnabled((value) => !value); }} title="Keeps the screen awake while Jarvis is visible. Uses more battery."><Sun className="h-3.5 w-3.5" />{active ? "Screen awake" : enabled ? "Awake requested" : "Keep screen awake"}</button>
    {error && <p role="status" className="mt-1 max-w-xs text-[11px] text-sky-300">{error}</p>}
  </div>;
}
