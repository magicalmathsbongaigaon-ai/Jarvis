import { cookies } from "next/headers";
import { safeReturnPath } from "@/lib/safe-return";
import { isAccountAllowed } from "@/lib/identity";
import { NextRequest, NextResponse } from "next/server";
import { getBaseUrl, getServerEnv } from "@/lib/env";
import {
  getGoogleRedirectUri,
  GOOGLE_OAUTH_STATE_COOKIE,
  readGoogleSession,
  writeGoogleSessionCookie,
} from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  const baseUrl = await getBaseUrl(req);
  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state");
  const oauthError = req.nextUrl.searchParams.get("error");

  if (oauthError) {
    return NextResponse.redirect(
      new URL(`/workspace?error=${encodeURIComponent(oauthError)}`, baseUrl)
    );
  }

  if (!code || !stateParam) {
    return NextResponse.redirect(
      new URL("/workspace?error=missing_oauth_code", baseUrl)
    );
  }

  let parsedState: { nonce?: string; returnTo?: string; mode?: string } = {};
  try {
    parsedState = JSON.parse(
      Buffer.from(stateParam, "base64url").toString("utf8")
    );
  } catch {
    return NextResponse.redirect(
      new URL("/workspace?error=invalid_oauth_state", baseUrl)
    );
  }

  const cookieStore = await cookies();
  const expectedNonce = cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_OAUTH_STATE_COOKIE);

  if (!expectedNonce || expectedNonce !== parsedState.nonce) {
    return NextResponse.redirect(
      new URL("/workspace?error=oauth_state_mismatch", baseUrl)
    );
  }

  const { googleClientId, googleClientSecret } = getServerEnv();
  const redirectUri = await getGoogleRedirectUri(req);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: googleClientId,
      client_secret: googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(
      new URL("/workspace?error=token_exchange_failed", baseUrl)
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };

  let profile: { email?: string; email_verified?: boolean; name?: string; picture?: string } = {};
  try {
    const userRes = await fetch(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      }
    );
    if (userRes.ok) {
      profile = (await userRes.json()) as typeof profile;
    }
  } catch {
    // Profile optional
  }

  if (!profile.email || profile.email_verified !== true) return NextResponse.redirect(new URL("/workspace?error=verified_google_account_required", baseUrl));
  if (!isAccountAllowed(profile.email)) return NextResponse.redirect(new URL("/workspace?error=account_not_allowed", baseUrl));
  const existing = await readGoogleSession();
  const sameAccount = Boolean(profile.email && profile.email === existing?.email);
  await writeGoogleSessionCookie({
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || (sameAccount ? existing?.refreshToken : undefined),
    expiresAt: Date.now() + (tokenData.expires_in || 3600) * 1000,
    scopes: tokenData.scope
      ? tokenData.scope.split(" ")
      : sameAccount ? existing?.scopes || [] : [],
    email: profile.email,
    name: profile.name,
    picture: profile.picture,
  });

  const destination = new URL(safeReturnPath(parsedState.returnTo), baseUrl);
  destination.searchParams.set("connected", "1");
  const granted = tokenData.scope?.split(" ") || [];
  if (
    (parsedState.mode === "gmail" || parsedState.mode === "gmail_send") &&
    !granted.includes("https://www.googleapis.com/auth/gmail.readonly")
  ) {
    destination.searchParams.set("gmail", "permission_missing");
  }
  return NextResponse.redirect(destination);
}
