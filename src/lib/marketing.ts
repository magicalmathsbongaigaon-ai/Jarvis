import { configuredOwner, isWorkspaceOwner } from "./identity";
import { accountEmail } from "./account-context";
import crypto from "node:crypto";
import { atomicDocument as atomicStore, readDocument } from "./durable-store";
import { encryptJson, decryptJson } from "./crypto";
import { generateGamezonePost } from "./gemini";
import { instagramRequest, requireInstagram } from "./instagram";

export interface BrandProfile { name: string; username: string; bookingUrl: string; address: string; offers: string; instructions: string }
export interface MarketingDraft { id: string; revision: number; day: string; createdAt: string; title: string; subtitle: string; caption: string; angle: string; brand: BrandProfile; status: "draft" | "publishing" | "published" | "uncertain"; mediaId?: string; containerId?: string; error?: string }
export interface MarketingState { brand: BrandProfile; dailyEnabled: boolean; drafts: MarketingDraft[]; lastPreparedDay?: string; lock?: { id: string; until: number }; error?: string }
export const defaultBrand = (email = configuredOwner()): BrandProfile => !isWorkspaceOwner(email) ? { name: "Your brand", username: "", bookingUrl: "", address: "", offers: "", instructions: "Describe your business, audience, brand colours and marketing goals here. Never invent prices or offers." } : ({ name: "PS Game Zone", username: "ps_gamezonee", bookingUrl: "https://psgamezonee.driveanywhere.in/", address: "Bongaigaon, Assam", offers: "", instructions: "Electric blue gaming cafe. Promote PS5 gaming and online seat booking. No invented prices, discounts, games or opening hours." });
export const emptyMarketing = (email = configuredOwner()): MarketingState => ({ brand: defaultBrand(email), dailyEnabled: false, drafts: [] });
export async function readMarketing(account?: string) { const email = await accountEmail(account); return readDocument("marketing", () => emptyMarketing(email), email); }
export function indiaDay() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()); }
export function validateBrand(raw: unknown): BrandProfile {
  if (!raw || typeof raw !== "object") throw new Error("Provide your gamezone details.");
  const record = raw as Record<string, unknown>;
  const read = (key: string, max: number) => { const value = record[key]; if (typeof value !== "string" || value.length > max) throw new Error(`Invalid brand ${key}.`); return value.trim(); };
  const profile = { name: read("name", 80), username: read("username", 30).replace(/^@/, ""), bookingUrl: read("bookingUrl", 250), address: read("address", 180), offers: read("offers", 1000), instructions: read("instructions", 1500) };
  if (!profile.name || !/^[a-zA-Z0-9_.]+$/.test(profile.username)) throw new Error("A brand name and valid Instagram username are required.");
  if (profile.bookingUrl) { const url = new URL(profile.bookingUrl); if (url.protocol !== "https:" || url.username || url.password || url.port) throw new Error("Use a public HTTPS booking link."); }
  return profile;
}
const angles = ["Squad gaming", "Friendly rivalry", "PS5 play session", "Weekend plans", "Book your gaming seat", "Local gaming community", "Challenge your friends"];
export async function prepareMarketingDraft(daily = false, wishes = "", account?: string) {
  const email = await accountEmail(account);
  const mutate = <R>(update: (state: MarketingState) => R) => atomicStore("marketing", () => emptyMarketing(email), update, email);
  if (wishes.length > 1500) throw new Error("Keep your post instructions under 1500 characters.");
  const day = indiaDay(), lockId = crypto.randomUUID();
  const claimed = await mutate((state) => {
    if (daily && (!state.dailyEnabled || state.lastPreparedDay === day)) return false;
    if (state.lock && state.lock.until > Date.now()) throw new Error("A marketing draft is already being generated. Please wait.");
    state.lock = { id: lockId, until: Date.now() + 5 * 60000 }; return true;
  });
  if (!claimed) return { skipped: true as const };
  try {
    const state = await readMarketing(email);
    validateBrand(state.brand);
    const choices = /game|gaming|ps5/i.test(state.brand.instructions + state.brand.name) ? angles : ["Brand introduction", "Useful tip", "Community spotlight", "Behind the scenes", "Customer questions", "Benefits", "Weekly inspiration"];
    const angle = choices[(Math.floor(Date.now() / 86400000) + state.drafts.filter((d) => d.day === day).length) % choices.length];
    const content = await generateGamezonePost(state.brand, angle, wishes, state.drafts.slice(0, 5).map((d) => d.title));
    const draft: MarketingDraft = { id: crypto.randomUUID(), revision: 1, day, createdAt: new Date().toISOString(), ...content, angle, brand: { ...state.brand }, status: "draft" };
    await mutate((current) => {
      if (current.lock?.id !== lockId) throw new Error("Generation took too long. Retry a fresh draft.");
      current.drafts.unshift(draft); current.drafts = current.drafts.slice(0, 40); current.lastPreparedDay = daily ? day : current.lastPreparedDay; current.error = undefined;
    });
    return { draft };
  } catch (err) { await mutate((current) => { current.error = err instanceof Error ? err.message.slice(0, 300) : "Draft generation failed."; }); throw err; }
  finally { await mutate((state) => { if (state.lock?.id === lockId) state.lock = undefined; }); }
}
export function editDraft(state: MarketingState, id: string, revision: number, raw: Record<string, unknown>) {
  const draft = state.drafts.find((item) => item.id === id);
  if (!draft || draft.status !== "draft" || draft.revision !== revision) throw new Error("This preview changed or was submitted. Refresh Marketing.");
  for (const [field, max] of [["title", 65], ["subtitle", 120], ["caption", 2200]] as const) {
    if (typeof raw[field] !== "string" || !raw[field].trim() || raw[field].length > max) throw new Error(`Invalid ${field}. Maximum ${max} characters.`);
    draft[field] = raw[field].trim();
  }
  draft.revision++; return draft;
}
interface MediaTicket { account: string; id: string; revision: number; expires: number; kind: "instagram-media" }
export function marketingMediaUrl(draft: MarketingDraft, base: string, account: string) {
  const token = encryptJson<MediaTicket>({ account, id: draft.id, revision: draft.revision, expires: Date.now() + 7 * 86400000, kind: "instagram-media" });
  return `${base.replace(/\/$/, "")}/api/instagram/media?token=${encodeURIComponent(token)}`;
}
export async function mediaDraft(token: string) {
  const ticket = decryptJson<MediaTicket>(token);
  if (!ticket || !ticket.account || ticket.kind !== "instagram-media" || ticket.expires <= Date.now()) throw new Error("This image preview expired.");
  const draft = (await readMarketing(ticket.account)).drafts.find((d) => d.id === ticket.id && d.revision === ticket.revision);
  if (!draft) throw new Error("This image preview changed. Refresh Marketing."); return draft;
}
export async function publishMarketingDraft(id: string, revision: number, base: string, account?: string, expectedAccountId?: string) {
  const email = await accountEmail(account);
  const mutate = <R>(update: (state: MarketingState) => R) => atomicStore("marketing", () => emptyMarketing(email), update, email);
  const connection = await requireInstagram("instagram_business_content_publish", email);
  if (!expectedAccountId || connection.accountId !== expectedAccountId) throw new Error("The connected Instagram account changed. Review a new publishing preview.");
  const draft = await mutate((state) => {
    const item = state.drafts.find((d) => d.id === id);
    if (!item || item.revision !== revision || item.status !== "draft") throw new Error("This post was changed or already submitted. Refresh Marketing and check Instagram.");
    if (item.brand.username.toLowerCase() !== connection.username.toLowerCase()) throw new Error("The approved account does not match the connected Instagram account.");
    item.status = "publishing"; return { ...item };
  });
  try {
    const container = await instagramRequest<{ id: string }>(connection.token, `${connection.accountId}/media`, { image_url: marketingMediaUrl(draft, base, email), caption: draft.caption }, "POST");
    if (!/^\d+$/.test(container.id)) throw new Error("Instagram did not return a media container.");
    await mutate((state) => { const item = state.drafts.find((d) => d.id === id)!; item.containerId = container.id; });
    // Container creation and publication can each succeed even if their HTTP response is lost.
    // Never retry a publish automatically; the durable publishing claim blocks duplicates.
    let ready = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      const status = await instagramRequest<{ status_code?: string }>(connection.token, container.id, { fields: "status_code" });
      if (status.status_code === "FINISHED") { ready = true; break; }
      if (status.status_code !== "IN_PROGRESS") break;
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 800));
    }
    if (!ready) throw new Error("The image container is not ready. Check this attempt in Instagram before retrying.");
    const published = await instagramRequest<{ id: string }>(connection.token, `${connection.accountId}/media_publish`, { creation_id: container.id }, "POST");
    if (!/^\d+$/.test(published.id)) throw new Error("Instagram did not return a published post ID.");
    await mutate((state) => { const item = state.drafts.find((d) => d.id === id)!; item.status = "published"; item.mediaId = published.id; item.error = undefined; });
    return { status: "done" as const, message: `Instagram confirmed your @${connection.username} post, Boss.`, htmlLink: `https://www.instagram.com/${connection.username}/` };
  } catch (err) {
    await mutate((state) => { const item = state.drafts.find((d) => d.id === id); if (item && item.status !== "published") { item.status = "uncertain"; item.error = "Instagram did not confirm this attempt. Check your account before any new submission."; } });
    throw err;
  }
}
