import "server-only";
import { db } from "../db";
import { getSettings, log, now } from "../core";
import { instantly, type InstantlyLead } from "../integrations/instantly";
import { handleInstantlyEvent } from "./events";
import { removalReason, saveStats } from "./email-stats";
import type { Enrollment } from "../types";

/** Every contact stored in the Instantly workspace, which is what counts against the plan's limit. */
export async function allInstantlyLeads(): Promise<InstantlyLead[]> {
  const out: InstantlyLead[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const res = await instantly.listLeads({ starting_after: cursor });
    out.push(...(res.items ?? []));
    cursor = res.next_starting_after;
    if (!cursor || (res.items?.length ?? 0) < 100) break;
  }
  return out;
}

export interface ContactRow {
  lead: InstantlyLead;
  campaignName: string;
  /** Added by this app's campaigns. Others are only ever removed by hand. */
  ours: boolean;
  reason: string | null;
  enrollment: Enrollment | null;
}

/** The contacts as they are now, with what the cleanup would do to each. */
export async function contactRows(): Promise<ContactRow[]> {
  const [leads, settings, campaigns, enrollments] = await Promise.all([
    allInstantlyLeads(), getSettings(), db().list("campaigns"), db().list("enrollments", { channel: "email" }),
  ]);
  const byCampaign = new Map(campaigns.filter((c) => c.instantly_campaign_id).map((c) => [c.instantly_campaign_id!, c]));
  const byExternal = new Map(enrollments.filter((e) => e.external_id).map((e) => [e.external_id!, e]));
  return leads.map((lead) => {
    const campaign = byCampaign.get(lead.campaign ?? "");
    const enrollment = byExternal.get(lead.id) ?? null;
    return {
      lead,
      campaignName: campaign?.name ?? (lead.campaign ? "Made in Instantly" : "Lead list"),
      ours: Boolean(campaign),
      reason: removalReason(lead, settings, Boolean(enrollment && enrollment.state !== "active")),
      enrollment,
    };
  });
}

/**
 * Deletes contacts that are done with from Instantly, after copying their numbers and recording
 * bounces and unsubscribes here. `only` removes exactly those contacts, whatever their state.
 */
export async function freeInstantlySpace(actor: string, only?: string[]) {
  const rows = await contactRows();
  await saveStats(rows.map((r) => r.lead));
  const chosen = only ? rows.filter((r) => only.includes(r.lead.id)) : rows.filter((r) => r.ours && r.reason);
  const removed = new Map<string, string>();
  const failed: string[] = [];
  for (const r of chosen) {
    const reason = only ? (r.reason ?? "removed by hand") : r.reason!;
    const email = r.lead.email?.toLowerCase();
    try {
      // Record what happened before the evidence leaves Instantly. Both of these also stop the sequence.
      if (email && r.lead.status === -1) await handleInstantlyEvent({ event_type: "email_bounced", lead_email: email });
      if (email && r.lead.status === -2) await handleInstantlyEvent({ event_type: "lead_unsubscribed", lead_email: email });
      await instantly.deleteLead(r.lead.id).catch((e: Error) => {
        if (!e.message.startsWith("Instantly 404")) throw e;
      });
      if (r.enrollment) {
        await db().update("enrollments", { id: r.enrollment.id }, {
          external_id: null,
          ...(r.enrollment.state === "active" ? { state: reason === "sequence finished" ? "completed" as const : "stopped" as const, next_action_at: null } : {}),
          last_activity_at: now(),
        });
      }
      removed.set(r.lead.id, reason);
    } catch (e) {
      failed.push(`${email}: ${(e as Error).message}`);
    }
  }
  if (removed.size) {
    await saveStats(rows.map((r) => r.lead).filter((l) => removed.has(l.id)), removed);
    await log(actor, "instantly.contacts_removed", "workspace", null, `${removed.size} removed from Instantly`);
  }
  if (failed.length) await log("system", "instantly.remove_failed", "workspace", null, failed.slice(0, 5).join("; "));
  return { removed: removed.size, failed: failed.length };
}

/** The timed version: copies everyone's numbers, and removes the finished ones if that is switched on. */
export async function syncContacts() {
  if ((await getSettings()).instantly_cleanup) return freeInstantlySpace("system");
  await saveStats(await allInstantlyLeads());
  return { removed: 0, failed: 0 };
}
