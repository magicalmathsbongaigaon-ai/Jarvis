import { APP_SHORTCUTS } from "./app-shortcuts";
export interface LaunchTarget {
  webUrl: string;
  appUrl?: string;
  appName?: string;
}

/** Only construct app intents from a fixed registry, never model-supplied schemes. */
export function getLaunchTarget(rawUrl: string, userAgent = ""): LaunchTarget | null {
  let url: URL;
  try { url = new URL(rawUrl); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  const webUrl = url.href;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const app = APP_SHORTCUTS.find((entry) => entry.hosts.includes(host)) || ((host === "google.com" && /^\/maps(?:\/|$)/.test(url.pathname))
    ? { name: "Google Maps", packageId: "com.google.android.apps.maps" } : undefined);
  const mobile = /Android|iPhone|iPad|iPod/i.test(userAgent);
  if (!app || !mobile || url.protocol !== "https:" || url.port) return { webUrl };
  // Strip fragments before adding our own #Intent block; never allow injection
  // of packages or schemes through a generated URL fragment.
  url.hash = "";
  const appUrl = /Android/i.test(userAgent)
    ? `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=${app.packageId};S.browser_fallback_url=${encodeURIComponent(webUrl)};end`
    : webUrl; // iOS uses the service's HTTPS universal link.
  return { webUrl, appUrl, appName: app.name };
}

interface LaunchEnvironment {
  mobile: boolean;
  userAgent?: string;
  openBlank: () => { opener: unknown; location: { replace: (url: string) => void }; close: () => void } | null;
  navigate: (url: string) => void;
}

/** Attempt the supported app directly; the OS may require a tap or use its website fallback. */
export function launchExternal(rawUrl: string, environment: LaunchEnvironment, preferApp = true): "app-attempt" | "tab" | "same-window" {
  const target = getLaunchTarget(rawUrl, environment.userAgent);
  if (!target) throw new Error("Jarvis received an unsupported website link.");
  if (preferApp && target.appUrl) { environment.navigate(target.appUrl); return "app-attempt"; }
  return openWebsite(target.webUrl, environment);
}

/** Mobile PWAs cannot depend on async popup permission after a voice command. */
export function openWebsite(rawUrl: string, environment: LaunchEnvironment): "tab" | "same-window" {
  const target = getLaunchTarget(rawUrl);
  if (!target) throw new Error("Jarvis received an unsupported website link.");
  if (!environment.mobile) {
    let tab: ReturnType<LaunchEnvironment["openBlank"]> = null;
    try {
      tab = environment.openBlank();
      if (tab) {
        // Remove opener before loading an external page, while retaining a
        // handle that can distinguish a blocked popup from an opened one.
        tab.opener = null;
        tab.location.replace(target.webUrl);
        return "tab";
      }
    } catch { tab?.close(); }
  }
  environment.navigate(target.webUrl);
  return "same-window";
}
