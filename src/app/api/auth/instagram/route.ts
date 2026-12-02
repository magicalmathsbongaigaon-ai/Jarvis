import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireOwner, AccessError } from "@/lib/access";
import { encryptJson } from "@/lib/crypto";
import { cloudStorageConfigured } from "@/lib/durable-store";
import { instagramConfig, instagramBaseUrl, INSTAGRAM_SCOPES, disconnectInstagram } from "@/lib/instagram";
export async function GET() {
  try {
    const owner = await requireOwner();
    const config = instagramConfig();
    if (!config.appId || !config.appSecret || !cloudStorageConfigured()) return NextResponse.redirect(`${instagramBaseUrl()}/marketing?instagram=setup_required`);
    const nonce = crypto.randomBytes(24).toString("hex");
    (await cookies()).set("jarvis-instagram-state", nonce, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
    const url = new URL("https://www.instagram.com/oauth/authorize");
    url.search = new URLSearchParams({ client_id: config.appId, redirect_uri: `${instagramBaseUrl()}/api/auth/instagram/callback`, response_type: "code", scope: INSTAGRAM_SCOPES.join(","), force_reauth: "true", state: encryptJson({ nonce, owner: owner.email?.toLowerCase(), expires: Date.now() + 600000 }) }).toString();
    return NextResponse.redirect(url);
  } catch (err) { return NextResponse.json({ error: err instanceof AccessError ? err.message : "Instagram connection could not start. Check Marketing setup." }, { status: err instanceof AccessError ? err.status : 503 }); }
}
export async function DELETE() {
  try { await requireOwner(); await disconnectInstagram(); return NextResponse.json({ message: "Instagram disconnected from Jarvis. You can also revoke access in Instagram settings." }); }
  catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Disconnect failed." }, { status: err instanceof AccessError ? err.status : 503 }); }
}
