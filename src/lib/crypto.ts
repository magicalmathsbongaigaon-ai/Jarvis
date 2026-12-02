import crypto from "node:crypto";
import { getServerEnv } from "./env";

let ephemeralDevSecret: string | null = null;

function getEncryptionKey(): Buffer {
  const { sessionSecret, googleClientSecret, geminiApiKey } = getServerEnv();
  const rawSecret =
    sessionSecret ||
    (process.env.NODE_ENV !== "production"
      ? (ephemeralDevSecret ??=
          googleClientSecret ||
          geminiApiKey ||
          "jarvis-local-dev-secret-change-in-prod")
      : googleClientSecret || geminiApiKey);

  if (!rawSecret) {
    throw new Error(
      "SESSION_SECRET is missing. Set SESSION_SECRET in .env.local or Vercel environment variables."
    );
  }

  return crypto.createHash("sha256").update(rawSecret).digest();
}

export function encryptJson<T>(payload: T): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptJson<T>(token: string): T | null {
  try {
    const key = getEncryptionKey();
    const buf = Buffer.from(token, "base64url");
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const ciphertext = buf.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}
