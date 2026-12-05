export const THEME_STORAGE_KEY = "jarvis-theme";
export const WAKE_STORAGE_KEY = "jarvis-wake-enabled";

export const JARVIS_THEMES = [
  { id: "blue", name: "Electric Blue", colors: "Cobalt + cyan", primary: "#0088ff", secondary: "#00f0ff", background: "#02050d", foreground: "#e6f4ff" },
  { id: "cyan", name: "Cyan", colors: "Ice cyan + aqua", primary: "#06b6d4", secondary: "#67e8f9", background: "#020b0f", foreground: "#e0fbff" },
  { id: "violet", name: "Nebula", colors: "Violet + pink", primary: "#a855f7", secondary: "#f472d0", background: "#090413", foreground: "#f5edff" },
  { id: "emerald", name: "Matrix", colors: "Emerald + mint", primary: "#10b981", secondary: "#67f5c0", background: "#020c09", foreground: "#e3fff3" },
  { id: "amber", name: "Solar", colors: "Amber + orange", primary: "#f59e0b", secondary: "#ffb86b", background: "#100a03", foreground: "#fff3dc" },
  { id: "crimson", name: "Iron Core", colors: "Crimson + gold", primary: "#f43f5e", secondary: "#fbbf24", background: "#100407", foreground: "#fff0ed" },
  { id: "scarlet", name: "Crimson", colors: "Scarlet + ruby", primary: "#dc2626", secondary: "#f87171", background: "#120305", foreground: "#ffe4e6" },
  { id: "silver", name: "Lunar Silver", colors: "Silver + ice blue", primary: "#94a3b8", secondary: "#e2f3ff", background: "#070a0f", foreground: "#f1f5f9" },
] as const;

export type JarvisThemeId = (typeof JARVIS_THEMES)[number]["id"];

export function resolveTheme(value: string | null | undefined) {
  const raw = value?.trim();
  const clean = raw?.toLowerCase();
  if (!clean) return JARVIS_THEMES[0];
  return (
    JARVIS_THEMES.find((theme) => theme.name === raw) ||
    JARVIS_THEMES.find((theme) => theme.id === raw) ||
    JARVIS_THEMES.find(
      (theme) =>
        theme.id === clean ||
        theme.name.toLowerCase() === clean ||
        (clean === "lunar" && theme.id === "silver")
    ) ||
    JARVIS_THEMES[0]
  );
}

export function wakeEnabledByDefault(value: string | null) {
  return value !== "false";
}

// The same allowlist is used before hydration and by the interactive picker.
export const THEME_BOOTSTRAP = `try{var t=${JSON.stringify(JARVIS_THEMES)};var s=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var v=t.find(function(x){return x.id===s})||t[0];document.documentElement.dataset.jarvisTheme=v.id;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',v.primary)}catch(e){}`;
