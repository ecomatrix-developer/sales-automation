import "server-only";
import { db, UniqueViolation } from "../db";
import { now } from "../core";
import { instantly, type InstantlyAccount } from "../integrations/instantly";
import { unipile, type UnipileAccount } from "../integrations/unipile";
import type { Channel } from "../types";

export async function saveAccount(channel: Channel, external_id: string, name: string, status: string) {
  const hit = await db().get("accounts", { channel, external_id });
  if (hit) {
    // Coming back online clears the rest period a disconnect imposed, so sending can resume at once.
    await db().update("accounts", { id: hit.id }, { name: name || hit.name, status, ...(status === "ok" && hit.status !== "ok" ? { next_send_after: null } : {}) });
    return;
  }
  try {
    await db().insert("accounts", [{ channel, external_id, name: name || external_id, status, enabled: true, daily_cap: null, cap_date: null, invites_today: 0, messages_today: 0, next_send_after: null, created_at: now() }]);
  } catch (e) {
    if (!(e instanceof UniqueViolation)) throw e;
  }
}

export const linkedinStatus = (a: Pick<UnipileAccount, "status">) => (a.status === "running" || a.status === "degraded" ? "ok" : a.status);
export const mailboxStatus = (a: Pick<InstantlyAccount, "status">) => (a.status === 1 ? "ok" : a.status === 2 ? "paused" : "error");

/** Brings the accounts list in line with a provider, including accounts removed there. */
export async function syncAccounts(channel: Channel) {
  const found =
    channel === "email"
      ? ((await instantly.listAccounts()).items ?? []).map((a) => ({ id: a.email, name: `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim(), status: mailboxStatus(a) }))
      : ((await unipile.listAccounts()).data ?? []).map((a) => ({ id: a.id, name: a.name ?? "LinkedIn account", status: linkedinStatus(a) }));
  for (const f of found) await saveAccount(channel, f.id, f.name, f.status);
  for (const a of await db().list("accounts", { channel }))
    if (!found.some((f) => f.id === a.external_id)) await db().update("accounts", { id: a.id }, { status: "removed" });
  return found.length;
}
