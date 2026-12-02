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
  const apps: Record<string, { name: string; packageId: string }> = {
    "youtube.com": { name: "YouTube", packageId: "com.google.android.youtube" },
    "m.youtube.com": { name: "YouTube", packageId: "com.google.android.youtube" },
    "youtu.be": { name: "YouTube", packageId: "com.google.android.youtube" },
    "instagram.com": { name: "Instagram", packageId: "com.instagram.android" },
    "whatsapp.com": { name: "WhatsApp", packageId: "com.whatsapp" },
    "web.whatsapp.com": { name: "WhatsApp", packageId: "com.whatsapp" },
    "wa.me": { name: "WhatsApp", packageId: "com.whatsapp" },
    "open.spotify.com": { name: "Spotify", packageId: "com.spotify.music" },
    "t.me": { name: "Telegram", packageId: "org.telegram.messenger" },
    "maps.google.com": { name: "Google Maps", packageId: "com.google.android.apps.maps" },
  };
  const app = apps[host] || ((host === "google.com" && /^\/maps(?:\/|$)/.test(url.pathname))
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
  openBlank: () => { opener: unknown; location: { replace: (url: string) => void }; close: () => void } | null;
  navigate: (url: string) => void;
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
