import crypto from "node:crypto";
import { safeReturnPath } from "@/lib/safe-return";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import {
  buildGoogleAuthUrl,
  getGoogleRedirectUri,
  GOOGLE_OAUTH_STATE_COOKIE,
} from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  const { googleClientId, googleClientSecret } = getServerEnv();
  if (!googleClientId || !googleClientSecret) {
    return NextResponse.redirect(
      new URL("/workspace?error=google_oauth_unconfigured", req.url)
    );
  }

  const rawMode = req.nextUrl.searchParams.get("mode");
  const mode =
    rawMode === "login"
      ? "login"
      : rawMode === "gmail_send"
        ? "gmail_send"
        : rawMode === "gmail"
          ? "gmail"
          : rawMode === "write"
            ? "write"
            : "readonly";
  const returnTo = safeReturnPath(req.nextUrl.searchParams.get("next"));
  const nonce = crypto.randomBytes(16).toString("hex");
  const statePayload = JSON.stringify({ nonce, returnTo, mode });
  const encodedState = Buffer.from(statePayload, "utf8").toString("base64url");

  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_OAUTH_STATE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  const redirectUri = await getGoogleRedirectUri(req);
  const authUrl = buildGoogleAuthUrl({
    redirectUri,
    state: encodedState,
    mode,
  });

  return NextResponse.redirect(authUrl);
}
