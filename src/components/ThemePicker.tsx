"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import { JARVIS_THEMES, resolveTheme, THEME_STORAGE_KEY } from "@/lib/appearance";

export function ThemePicker() {
  const [selected, setSelected] = useState<string>("blue");
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const apply = (value: string | null | undefined) => {
      const theme = resolveTheme(value);
      document.documentElement.dataset.jarvisTheme = theme.id;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.primary);
      setSelected(theme.id);
    };
    queueMicrotask(() => {
      try { apply(localStorage.getItem(THEME_STORAGE_KEY)); }
      catch { apply(document.documentElement.dataset.jarvisTheme); }
    });
    const sync = (event: StorageEvent) => { if (event.key === THEME_STORAGE_KEY || event.key === null) apply(event.newValue); };
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !detailsRef.current?.contains(event.target) && detailsRef.current) detailsRef.current.open = false;
    };
    window.addEventListener("storage", sync);
    document.addEventListener("pointerdown", dismiss);
    return () => { window.removeEventListener("storage", sync); document.removeEventListener("pointerdown", dismiss); };
  }, []);

  return (
    <details ref={detailsRef} className="relative" onKeyDown={(event) => {
      if (event.key === "Escape" && detailsRef.current) {
        detailsRef.current.open = false;
        detailsRef.current.querySelector("summary")?.focus();
      }
    }}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/10 px-3 py-1.5 text-xs text-cyan-100 [&::-webkit-details-marker]:hidden">
        <Palette className="h-3.5 w-3.5" /> Theme
      </summary>
      <div className="fixed left-4 right-4 top-28 z-50 mt-3 max-h-[75vh] overflow-y-auto rounded-2xl border border-sky-400/35 bg-[var(--surface-panel)] p-3 shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:w-[21rem]" aria-label="Colour themes">
        <p className="mb-3 px-1 font-mono text-xs uppercase tracking-widest text-cyan-200">Choose your atmosphere (8 themes)</p>
        <div className="grid grid-cols-2 gap-2">
          {JARVIS_THEMES.map((theme) => (
            <button key={theme.id} type="button" aria-pressed={selected === theme.id}
              onClick={() => {
                setSelected(theme.id);
                document.documentElement.dataset.jarvisTheme = theme.id;
                document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.primary);
                try { localStorage.setItem(THEME_STORAGE_KEY, theme.id); } catch { /* Still apply for this session. */ }
              }}
              className="rounded-xl border border-sky-500/20 p-2 text-left transition hover:border-cyan-300/70 aria-pressed:border-cyan-300 aria-pressed:bg-sky-500/15">
              <span className="mb-2 flex h-8 items-center justify-end rounded-lg px-2" style={{ background: `linear-gradient(120deg, ${theme.primary}, ${theme.secondary})` }}>
                {selected === theme.id && <Check className="h-4 w-4 text-black" />}
              </span>
              <span className="block text-xs font-semibold text-cyan-100">{theme.name}</span>
              <span className="mt-0.5 block text-[10px] text-sky-300">{theme.colors}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 px-1 text-[10px] text-sky-300/80">Saved on this device. Applies across Jarvis.</p>
      </div>
    </details>
  );
}
