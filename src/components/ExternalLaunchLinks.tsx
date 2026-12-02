"use client";

import { useSyncExternalStore } from "react";
import { getLaunchTarget } from "@/lib/external-links";

const subscribe = () => () => {};
export function ExternalLaunchLinks({ url, label }: { url: string; label?: string }) {
  const userAgent = useSyncExternalStore(subscribe, () => navigator.userAgent, () => "");
  const target = getLaunchTarget(url, userAgent);
  if (!target) return <span>Unsupported link. Please request the official website.</span>;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      {target.appUrl && (
        <a href={target.appUrl} className="rounded-full bg-cyan-400 px-3 py-1.5 font-semibold text-slate-950">
          Open {target.appName} app
        </a>
      )}
      <a href={target.webUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-sky-400/50 px-3 py-1.5 text-cyan-100">
        Open {target.appUrl ? "website" : label || "website"}
      </a>
      {target.appUrl && <p className="w-full text-[11px] text-sky-300">Tap to open the installed app. If unavailable, use the website.</p>}
    </div>
  );
}
