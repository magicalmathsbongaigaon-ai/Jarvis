import { cookies } from "next/headers";
import { decryptJson, encryptJson } from "./crypto";
import { getBaseUrl, getServerEnv } from "./env";
import { readDocument, atomicDocument, cloudStorageConfigured } from "./durable-store";
import { configuredOwner } from "./identity";

export const GOOGLE_SESSION_COOKIE = "jarvis_google_session";
export const GOOGLE_OAUTH_STATE_COOKIE = "jarvis_google_oauth_state";

export const READONLY_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
];

export const WRITE_SCOPES = [
  ...READONLY_SCOPES,
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

export const GMAIL_READ_SCOPES = [
  ...READONLY_SCOPES,
  "https://www.googleapis.com/auth/gmail.readonly",
];

export const GMAIL_SEND_SCOPES = [
  ...GMAIL_READ_SCOPES,
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.send",
];

export interface GoogleSessionData {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  scopes: string[];
  email?: string;
  name?: string;
  picture?: string;
}

export function hasScope(session: GoogleSessionData | null, scope: string): boolean {
  if (!session) return false;
  return session.scopes.includes(scope);
}

export function buildGoogleAuthUrl(params: {
  redirectUri: string;
  state: string;
  mode: "login" | "readonly" | "write" | "gmail" | "gmail_send";
}): string {
  const { googleClientId } = getServerEnv();
  if (!googleClientId) {
    throw new Error("GOOGLE_CLIENT_ID is not configured.");
  }

  const scopes =
    params.mode === "login"
      ? ["openid", "email", "profile"]
      : params.mode === "gmail_send"
        ? GMAIL_SEND_SCOPES
        : params.mode === "gmail"
          ? GMAIL_READ_SCOPES
          : params.mode === "write"
            ? WRITE_SCOPES
            : READONLY_SCOPES;

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", googleClientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", "consent");
  if (params.mode === "login") url.searchParams.set("prompt", "select_account");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export async function getGoogleRedirectUri(request?: Request): Promise<string> {
  const baseUrl = await getBaseUrl(request);
  return `${baseUrl}/api/auth/google/callback`;
}

export async function readGoogleSession(): Promise<GoogleSessionData | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(GOOGLE_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return decryptJson<GoogleSessionData>(raw);
}

export async function writeGoogleSessionCookie(
  session: GoogleSessionData
): Promise<void> {
  const cookieStore = await cookies();
  const encrypted = encryptJson(session);
  cookieStore.set(GOOGLE_SESSION_COOKIE, encrypted, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export async function clearGoogleSessionCookie(): Promise<void> {
  const session = await readGoogleSession();
  if (session?.email && cloudStorageConfigured()) {
    await atomicDocument(
      "google-background",
      () => ({ encrypted: "" }),
      (state) => {
        state.encrypted = "";
      },
      session.email.toLowerCase()
    );
  }
  const cookieStore = await cookies();
  cookieStore.delete(GOOGLE_SESSION_COOKIE);
}

export async function enableBackgroundGoogle() {
  const session = await readGoogleSession();
  if (session?.email && cloudStorageConfigured()) {
    await atomicDocument(
      "google-background",
      () => ({ encrypted: "" }),
      (state) => {
        state.encrypted = encryptJson(session);
      },
      session.email.toLowerCase()
    );
  }
}

export async function getValidGoogleAccessToken(
  background = false,
  email = configuredOwner()
): Promise<{
  session: GoogleSessionData;
  accessToken: string;
} | null> {
  const saved = background
    ? await readDocument("google-background", () => ({ encrypted: "" }), email)
    : null;
  const session = background
    ? decryptJson<GoogleSessionData>(saved?.encrypted || "")
    : await readGoogleSession();
  if (!session) return null;
  if (background && session.email?.toLowerCase() !== email.toLowerCase()) return null;

  if (session.expiresAt > Date.now() + 60_000) {
    return { session, accessToken: session.accessToken };
  }

  if (!session.refreshToken) {
    return null;
  }

  const { googleClientId, googleClientSecret } = getServerEnv();
  if (!googleClientId || !googleClientSecret) {
    return null;
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: googleClientId,
      client_secret: googleClientSecret,
      refresh_token: session.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);

  if (!res?.ok) {
    return null;
  }

  const data = (await res.json()) as {
    access_token: string;
    expires_in: number;
    scope?: string;
  };

  const updated: GoogleSessionData = {
    ...session,
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    scopes: data.scope ? data.scope.split(" ") : session.scopes,
  };

  try {
    if (background) {
      const savedUpdate = await atomicDocument(
        "google-background",
        () => ({ encrypted: "" }),
        (state) => {
          if (state.encrypted !== saved?.encrypted) return false;
          state.encrypted = encryptJson(updated);
          return true;
        },
        email
      );
      if (!savedUpdate) return null;
    } else {
      await writeGoogleSessionCookie(updated);
    }
  } catch {
    // Ignore cookie mutation errors if called from non-mutable context
  }

  return { session: updated, accessToken: updated.accessToken };
}
