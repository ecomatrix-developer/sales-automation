import "server-only";
import { db, UniqueViolation } from "../db";
import { now } from "../core";
import type { InstantlyLead } from "../integrations/instantly";
import type { Settings } from "../types";

/**
 * Each contact's numbers, copied from Instantly so they survive when the contact is removed there.
 * Kept in the webhook_events table (a keyed JSON store), so no database change is needed.
 */
export interface EmailStat {
  email: string;
  name: string;
  company: string;
  /** Instantly's campaign id */
  campaign: string;
  /** 1 active, 2 paused, 3 completed, -1 bounced, -2 unsubscribed, -3 skipped */
  status: number;
  opens: number;
  clicks: number;
  replies: number;
  lastContact: string | null;
  lastOpen: string | null;
  lastClick: string | null;
  lastReply: string | null;
  removedAt: string | null;
  removedReason: string;
}

const PROVIDER = "email_stats";

/** Why this contact no longer needs a place in Instantly, or null while they should stay. */
export function removalReason(l: InstantlyLead, s: Pick<Settings, "cleanup_after_days">, stoppedHere: boolean): string | null {
  if (l.status === -1) return "hard bounce";
  if (l.status === -2) return "unsubscribed";
  if ((l.email_reply_count ?? 0) > 0) return "replied";
  if (stoppedHere) return "stopped in this app";
  if (l.status === 3 && (!l.timestamp_last_contact || Date.now() - Date.parse(l.timestamp_last_contact) >= s.cleanup_after_days * 86400_000))
    return "sequence finished";
  return null;
}

export async function storedStats(): Promise<EmailStat[]> {
  return (await db().list("webhook_events", { provider: PROVIDER })).map((r) => r.payload as EmailStat);
}

/** Writes only what changed, as this runs on every sync. Pass `removed` when taking people out of Instantly. */
export async function saveStats(leads: InstantlyLead[], removed?: Map<string, string>) {
  const rows = leads.filter((l) => l.email);
  if (!rows.length) return;
  const keys = rows.map((l) => `${PROVIDER}:${l.email!.toLowerCase()}`);
  const known = new Map((await db().list("webhook_events", { event_key: keys })).map((r) => [r.event_key, r.payload as EmailStat]));
  for (const [i, l] of rows.entries()) {
    const before = known.get(keys[i]);
    const reason = removed?.get(l.id);
    const next: EmailStat = {
      email: l.email!.toLowerCase(),
      name: `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim(),
      company: l.company_name ?? "",
      campaign: l.campaign ?? "",
      status: l.status ?? 1,
      opens: l.email_open_count ?? 0,
      clicks: l.email_click_count ?? 0,
      replies: l.email_reply_count ?? 0,
      lastContact: l.timestamp_last_contact ?? null,
      lastOpen: l.timestamp_last_open ?? null,
      lastClick: l.timestamp_last_click ?? null,
      lastReply: l.timestamp_last_reply ?? null,
      removedAt: reason ? now() : null,
      removedReason: reason ?? "",
    };
    if (before && JSON.stringify(before) === JSON.stringify(next)) continue;
    if (before) await db().update("webhook_events", { event_key: keys[i] }, { payload: next });
    else
      try {
        await db().insert("webhook_events", [{ provider: PROVIDER, event_key: keys[i], payload: next, error: null, created_at: now() }]);
      } catch (e) {
        if (!(e instanceof UniqueViolation)) throw e;
      }
  }
}
