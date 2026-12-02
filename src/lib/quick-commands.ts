import type { ChatActionResult, MemoryItem } from "./types";
import { findAppShortcut } from "./app-shortcuts";

interface QuickCommand {
  reply: string;
  actionResult: ChatActionResult | null;
  newMemories: Array<{ content: string; category: "preference" }>;
  needsServerMemories?: boolean;
}

function websiteUrl(value: string): string | null {
  const clean = value.trim().replace(/[.,!?]+$/, "");
  if (!/^(?:https?:\/\/|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]|$))/i.test(clean)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function savedWebsite(memories: Pick<MemoryItem, "content" | "updatedAt">[]): string | null {
  const candidates = memories.filter((memory) => /(?:\bmy\b|\buser'?s\b|\bboss'?s\b|\bmeri\b|\bmera\b|मेरी|मेरा)/i.test(memory.content)
    && /\bwebsite\b|\bsite\b|वेबसाइट/i.test(memory.content))
    .flatMap((memory) => {
      const links = memory.content.match(/https?:\/\/[^\s<>"']+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/gi) || [];
      const urls = [...new Set(links.map(websiteUrl).filter((url): url is string => Boolean(url)))];
      return urls.length === 1 ? [{ url: urls[0], main: /\bmain website\b|\bprimary website\b/i.test(memory.content), updatedAt: memory.updatedAt }] : [];
    });
  const main = candidates.filter((candidate) => candidate.main).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (main.length && (!main[1] || main[0].updatedAt > main[1].updatedAt)) return main[0].url;
  const unique = [...new Set(candidates.map((candidate) => candidate.url))];
  return unique.length === 1 ? unique[0] : null;
}

/** Resolve only complete, simple commands. Compound requests still go to AI. */
export function resolveQuickCommand(raw: string, memories: Pick<MemoryItem, "content" | "updatedAt">[] = []): QuickCommand | null {
  const message = raw.trim().replace(/^(?:hey\s+jarvis[,!\s]*|jarvis[,!\s]*)/i, "").replace(/^please\s+/i, "").replace(/\s+please[.!?]*$/i, "").replace(/[.!?]+$/, "").trim();
  const registration = message.match(/^(?:remember(?: that)?\s+)?(?:(?:set|save)\s+)?(?:my|meri|mera)\s+(?:main\s+)?(?:website|site)\s+(?:(?:is|hai|to|as)\s+)?(\S+)$/i);
  if (registration) {
    const url = websiteUrl(registration[1]);
    if (url) return { reply: `Main website saved, Boss: ${url}`, actionResult: null, newMemories: [{ content: `My main website is ${url}`, category: "preference" }] };
  }
  const opening = message.match(/^(?:open|launch|kholo|khol do)\s+(.+)$/i)
    || message.match(/^(.+?)\s+(?:kholo|khol do|खोलो|खोल दो)$/i);
  if (!opening) return null;
  const target = opening[1].trim();
  const personal = /^(?:my|meri|mera|मेरी|मेरा)\s+(?:main\s+)?(?:website|site|वेबसाइट)$/i.test(target);
  const urls: Record<string, string> = {
    youtube: "https://www.youtube.com/", google: "https://www.google.com/", gmail: "https://mail.google.com/",
    instagram: "https://www.instagram.com/", whatsapp: "https://www.whatsapp.com/", maps: "https://www.google.com/maps",
    "google maps": "https://www.google.com/maps", spotify: "https://open.spotify.com/", telegram: "https://t.me/", chatgpt: "https://chatgpt.com/",
  };
  const name = target.toLowerCase().replace(/\s+(?:app|website|site)$/i, "");
  const shortcut = findAppShortcut(target) || findAppShortcut(name);
  const known = Boolean(shortcut) || Object.hasOwn(urls, name);
  const url = personal ? savedWebsite(memories) : shortcut?.webUrl || (known ? urls[name] : null) || (!/\s/.test(target) ? websiteUrl(target) : null);
  if (personal && !url) return {
    reply: 'Boss, apni main website ek baar save kijiye: "My website is https://your-domain.com". Phir "open my website" seedha chalega.',
    actionResult: null, newMemories: [], needsServerMemories: true,
  };
  if (!url) return null;
  const label = personal ? "your website" : target;
  const app = Boolean(shortcut) && !/\s+(?:website|site)$/i.test(target);
  return {
    reply: app ? `Trying to open ${shortcut!.name}, Boss.` : `Opening ${label}, Boss.`,
    actionResult: { type: "open_url", message: `Opening ${label}`, url, label, preferApp: app }, newMemories: [],
  };
}
