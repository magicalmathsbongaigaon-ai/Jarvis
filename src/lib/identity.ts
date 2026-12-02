export function configuredOwner() { return (process.env.JARVIS_OWNER_EMAIL || "psgamezonee@gmail.com").trim().toLowerCase(); }
export function isWorkspaceOwner(email?: string) { return Boolean(email && email.toLowerCase() === configuredOwner()); }
export function isAccountAllowed(email?: string) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  const invited = process.env.JARVIS_ALLOWED_EMAILS?.trim();
  return !invited || isWorkspaceOwner(email) || invited.split(",").some((item) => item.trim().toLowerCase() === email.toLowerCase());
}
// The server-only scheduler registry keeps a stable key when the primary admin changes.
// All personal data, tokens, marketing drafts and receipts use the signed-in email.
export function businessStorageIdentity() { return (process.env.JARVIS_BUSINESS_STORAGE_ID || "magicalmaths.bongaigaon@gmail.com").trim().toLowerCase(); }
