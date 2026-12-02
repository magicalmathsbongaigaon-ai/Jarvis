import { readGoogleSession } from "./google-auth";
import { isAccountAllowed } from "./identity";
// Explicit accounts are supplied only by trusted cron jobs or encrypted media tickets.
// HTTP routes always resolve the caller from their encrypted Google session.
export async function accountEmail(explicit?: string) {
  const email = (explicit || (await readGoogleSession())?.email || "").trim().toLowerCase();
  if (!isAccountAllowed(email)) throw new Error("Sign in with an allowed Google account.");
  return email;
}
