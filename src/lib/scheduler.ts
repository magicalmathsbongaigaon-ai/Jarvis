import { atomicDocument, readDocument } from "./durable-store";
import { businessStorageIdentity, configuredOwner, isAccountAllowed } from "./identity";
type Kind = "brief" | "instagram";
const initial = () => ({ users: {} as Record<string, Partial<Record<Kind, boolean>>> });
export async function registerSchedule(email: string, kind: Kind, enabled: boolean) {
  await atomicDocument("scheduled-users", initial, (state) => {
    if (enabled && !state.users[email]?.[kind] && Object.values(state.users).filter((entry) => entry[kind]).length >= 16) throw new Error("The shared daily scheduler is full (16 accounts). On-demand generation still works.");
    state.users[email] = { ...state.users[email], [kind]: enabled };
    if (!state.users[email].brief && !state.users[email].instagram) delete state.users[email];
  }, businessStorageIdentity());
}
export async function runScheduled(kind: Kind, handler: (email: string) => Promise<unknown>) {
  const registry = await readDocument("scheduled-users", initial, businessStorageIdentity());
  const accounts = [...new Set([...(kind === "brief" ? [configuredOwner()] : []), ...Object.entries(registry.users).filter(([, value]) => value[kind]).map(([email]) => email)])].filter(isAccountAllowed);
  let completed = 0, failed = 0;
  for (let i = 0; i < accounts.length; i += 4) {
    const results = await Promise.allSettled(accounts.slice(i, i + 4).map(handler));
    completed += results.filter((result) => result.status === "fulfilled").length; failed += results.filter((result) => result.status === "rejected").length;
  }
  return { completed, failed };
}
