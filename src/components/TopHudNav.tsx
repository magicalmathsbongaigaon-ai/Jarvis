"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Brain,
  Cpu,
  Download,
  LayoutGrid,
  ShieldCheck,
  ListTodo,
} from "lucide-react";
import type { AppStatusResponse } from "@/lib/types";
import { ThemePicker } from "@/components/ThemePicker";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function TopHudNav({ status }: { status?: AppStatusResponse | null }) {
  const pathname = usePathname();
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installHelp, setInstallHelp] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    const standalone = window.matchMedia("(display-mode: standalone)");
    const syncInstalled = () => setInstalled(standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); setInstallHelp(false); };
    queueMicrotask(syncInstalled);
    standalone.addEventListener("change", syncInstalled);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", onInstalled);
      standalone.removeEventListener("change", syncInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) { setInstallHelp((value) => !value); return; }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome !== "accepted") setInstallHelp(true);
    } catch { setInstallHelp(true); }
    finally { setInstallPrompt(null); }
  };

  const navItems = [
    { href: "/", label: "Core", icon: Cpu },
    { href: "/workspace", label: "Workspace", icon: LayoutGrid },
    { href: "/memory", label: "Memory", icon: Brain },
    { href: "/tasks", label: "Tasks", icon: ListTodo },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-sky-500/20 bg-[var(--background)]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-full border border-cyan-400/50 bg-sky-500/15 shadow-[0_0_18px_var(--theme-glow)]">
            <div className="h-3 w-3 rounded-full bg-cyan-300 shadow-[0_0_12px_var(--jarvis-secondary)]" />
          </div>
          <div>
            <div className="font-mono text-sm font-bold tracking-[0.24em] text-cyan-200 group-hover:text-white transition-colors">
              J.A.R.V.I.S.
            </div>
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-sky-400/80">
              Personal Neural Core
            </div>
          </div>
        </Link>

        <nav className="order-3 flex w-full flex-wrap items-center justify-center gap-1 sm:order-none sm:w-auto sm:gap-2">
          {navItems.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? "border border-cyan-400/60 bg-sky-500/20 text-cyan-100 shadow-[0_0_16px_var(--theme-glow)]"
                    : "border border-transparent text-sky-300/75 hover:border-sky-500/30 hover:bg-sky-500/10 hover:text-cyan-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <ThemePicker />
          {!installed && (
            <button
              onClick={handleInstall}
              className="flex items-center gap-1.5 rounded-full border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 transition-all cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install App</span>
            </button>
          )}

          {status && (
            <Link
              href="/workspace"
              className={`hidden sm:flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-mono transition-colors ${
                status.google.connected
                  ? "border-cyan-400/40 bg-cyan-500/10 text-cyan-200"
                  : "border-sky-500/25 bg-sky-950/40 text-sky-300/75 hover:border-sky-400/50"
              }`}
              title={
                status.google.connected
                  ? `Connected as ${status.google.email || "Google User"}`
                  : "Connect Google OAuth"
              }
            >
              <ShieldCheck className="h-3 w-3" />
              <span>{status.google.connected ? "GOOGLE OK" : "LINK GOOGLE"}</span>
            </Link>
          )}
        </div>
      </div>
      {installHelp && !installed && (
        <div className="mx-auto max-w-5xl px-4 pb-3 text-xs leading-relaxed text-sky-200" role="status">
          <p>Android: open this site in Chrome, then menu (⋮) → Add to Home screen → Install.</p>
          <p>iPhone: open in Safari, then Share → Add to Home Screen.</p>
          <p className="mt-1 text-sky-300/80">An internet connection is needed for AI replies. Keep Jarvis open to use voice commands.</p>
        </div>
      )}
    </header>
  );
}
