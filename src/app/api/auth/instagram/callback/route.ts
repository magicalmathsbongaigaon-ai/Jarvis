import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { readMarketing, emptyMarketing } from "@/lib/marketing";
import { atomicDocument } from "@/lib/durable-store";
import { requireOwner } from "@/lib/access";
import { decryptJson } from "@/lib/crypto";
import { instagramBaseUrl, instagramConfig, instagramRequest, saveInstagramConnection } from "@/lib/instagram";
export async function GET(req: NextRequest) {
  const destination = new URL("/marketing", instagramBaseUrl());
  try {
    const owner = await requireOwner();
    const jar = await cookies(), expected = jar.get("jarvis-instagram-state")?.value;
    jar.delete("jarvis-instagram-state");
    const state = decryptJson<{ nonce: string; owner: string; expires: number }>(req.nextUrl.searchParams.get("state") || "");
    if (!expected || !state || state.nonce !== expected || state.owner !== owner.email?.toLowerCase() || state.expires < Date.now()) throw new Error("state_invalid");
    if (req.nextUrl.searchParams.has("error")) throw new Error("permission_denied");
    const code = req.nextUrl.searchParams.get("code"); if (!code || code.length > 4000) throw new Error("code_missing");
    const config = instagramConfig();
    const response = await fetch("https://api.instagram.com/oauth/access_token", { method: "POST", body: new URLSearchParams({ client_id: config.appId, client_secret: config.appSecret, grant_type: "authorization_code", redirect_uri: `${instagramBaseUrl()}/api/auth/instagram/callback`, code }), signal: AbortSignal.timeout(20000), cache: "no-store" });
    type Token = { access_token?: string; user_id?: string | number; permissions?: string | string[] };
    const payload = await response.json() as Token & { data?: Token[] };
    const short = payload.data?.[0] || payload;
    if (!response.ok || !short.access_token || !short.user_id) throw new Error("token_exchange_failed");
    const exchange = new URL("https://graph.instagram.com/access_token"); exchange.search = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: config.appSecret, access_token: short.access_token }).toString();
    const longResponse = await fetch(exchange, { signal: AbortSignal.timeout(15000), cache: "no-store" });
    const long = await longResponse.json() as { access_token?: string; expires_in?: number };
    if (!longResponse.ok || !long.access_token || !long.expires_in) throw new Error("long_token_failed");
    const profile = await instagramRequest<{ user_id?: string; username?: string }>(long.access_token, "me", { fields: "user_id,username" });
    const email = owner.email!.toLowerCase(), brand = (await readMarketing(email)).brand;
    if (!profile.username || (brand.username && profile.username.toLowerCase() !== brand.username.toLowerCase())) throw new Error("wrong_instagram_account");
    const scopes = Array.isArray(short.permissions) ? short.permissions : (short.permissions || "").split(/[,\s]+/).filter(Boolean);
    await saveInstagramConnection({ token: long.access_token, accountId: String(profile.user_id || short.user_id), username: profile.username!, expires: Date.now() + long.expires_in * 1000, scopes, refreshedAt: Date.now() });
    await atomicDocument("marketing", () => emptyMarketing(email), (state) => { if (!state.brand.username) state.brand.username = profile.username!; }, email);
    destination.searchParams.set("instagram", "connected");
  } catch (err) {
    const reason = err instanceof Error && ["state_invalid", "permission_denied", "code_missing", "token_exchange_failed", "long_token_failed", "wrong_instagram_account"].includes(err.message) ? err.message : "connection_failed";
    destination.searchParams.set("instagram", reason);
  }
  return NextResponse.redirect(destination);
}
