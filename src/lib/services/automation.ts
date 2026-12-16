import "server-only";
import { db } from "../db";
import { isDemo } from "../env";
import { getSettings, log, now, suppress, suppressionReason } from "../core";
import { mergeVars } from "../merge";
import { instantly } from "../integrations/instantly";
import { firstMessageAt } from "./linkedin";
import { removalReason, saveStats } from "./email-stats";
import { PROGRESS_STAGES, stagesFor, type Channel, type Enrollment, type Lead, type Stage } from "../types";

export interface Outcome {
  done: number;
  skipped: { name: string; reason: string }[];
  /** Set on a preview when the main sending switch is off. */
  paused?: boolean;
}
const nameOf = (l: Lead) => `${l.first_name} ${l.last_name}`.trim() || l.email || "Lead";

/** "Send to automation": puts leads in the Ready column. Nothing is contacted yet. */
export async function enroll(leadIds: string[], channel: Channel, campaignId: string | null, actor: string): Promise<Outcome> {
  if (channel === "email" && !(campaignId && (await db().get("campaigns", { id: campaignId })))) throw new Error("Choose an email campaign.");
  const campaign_id = channel === "email" ? campaignId : null;
  const leads = await db().list("leads", { id: leadIds });
  const existing = await db().list("enrollments", { lead_id: leadIds, channel });
  const out: Outcome = { done: 0, skipped: [] };
  const rows: Partial<Enrollment>[] = [];
  for (const lead of leads) {
    const reason =
      existing.some((e) => e.lead_id === lead.id) ? "already in the automation board"
      : channel === "email" && !lead.email ? "no email address"
      : channel === "email" && lead.email_status === "invalid" ? "email is invalid"
      : channel === "email" && lead.email_status === "risky" ? "risky email: use LinkedIn only"
      : channel === "email" && lead.bucket === 1 ? "past contact: email personally, not through Instantly"
      : channel === "linkedin" && !lead.public_identifier && !lead.provider_id ? "no LinkedIn profile"
      : await suppressionReason(lead);
    if (reason) {
      out.skipped.push({ name: nameOf(lead), reason });
      continue;
    }
    rows.push({
      lead_id: lead.id, channel, campaign_id, stage: "ready", state: "active", step: 0, next_action_at: null,
      account_id: null, external_id: null, chat_id: null, connection_status: "none", retries: 0, last_error: null,
      last_activity_at: now(), created_at: now(),
    });
  }
  await db().insert("enrollments", rows);
  out.done = rows.length;
  if (rows.length) await log(actor, "automation.queued", campaign_id ? "campaign" : "channel", campaign_id ?? channel, `${rows.length} lead(s) ready on ${channel}`);
  return out;
}

/** The human action that actually starts outreach for Ready cards. */
export async function startAutomation(enrollmentIds: string[], actor: string, dryRun = false): Promise<Outcome> {
  const settings = await getSettings();
  if (settings.sending_paused && !dryRun) throw new Error("Sending is switched off. A super admin turns it on with the button above the board.");
  const ready = await db().list("enrollments", { id: enrollmentIds, stage: "ready", state: "active" });
  const out: Outcome = { done: 0, skipped: [] };
  if (!ready.length) return out;

  const campaigns = new Map((await db().list("campaigns")).map((c) => [c.id, c]));
  const all = await db().list("enrollments");
  const leads = new Map((await db().list("leads")).map((l) => [l.id, l]));
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const perCompany = new Map<string, Set<string>>();
  for (const e of all) {
    const l = leads.get(e.lead_id);
    if (e.stage !== "ready" && e.created_at >= weekAgo && l?.company_domain)
      perCompany.set(l.company_domain, (perCompany.get(l.company_domain) ?? new Set()).add(l.id));
  }

  const approved: Enrollment[] = [];
  for (const e of ready) {
    const lead = leads.get(e.lead_id)!;
    const campaign = e.campaign_id ? campaigns.get(e.campaign_id) : undefined;
    const group = perCompany.get(lead.company_domain) ?? new Set<string>();
    const otherCampaign = all.some((o) => o.lead_id === e.lead_id && o.id !== e.id && o.stage !== "ready" && o.state === "active" && Boolean(o.campaign_id && e.campaign_id && o.campaign_id !== e.campaign_id));
    const blocked =
      e.channel === "linkedin"
        ? !settings.linkedin_sequence_approved ? "approve the LinkedIn messages first (LinkedIn messages page)" : null
        : !campaign ? "no campaign on this card"
        : campaign.status === "draft" ? `campaign ${campaign.code} is not approved yet`
        : campaign.status === "paused" ? `campaign ${campaign.code} is paused`
        : !campaign.instantly_campaign_id ? `campaign ${campaign.code} is not synced to Instantly`
        : null;
    // LinkedIn first: the email for the same person starts a few days after the invitation.
    const liSent = e.channel === "email" && settings.email_after_linkedin_days > 0
      ? all.find((o) => o.lead_id === e.lead_id && o.channel === "linkedin" && o.connection_status === "pending" && Date.now() - Date.parse(o.last_activity_at) < settings.email_after_linkedin_days * 86400_000)
      : undefined;
    const reason =
      (await suppressionReason(lead)) ??
      blocked ??
      (liSent ? `LinkedIn invitation went ${Math.max(0, Math.floor((Date.now() - Date.parse(liSent.last_activity_at)) / 86400_000))} day(s) ago; email starts ${settings.email_after_linkedin_days} days after it` : null) ??
      (otherCampaign ? "already in an active sequence for another campaign"
      : lead.company_domain && !group.has(lead.id) && group.size >= settings.max_per_company_week ? `limit of ${settings.max_per_company_week} people per company this week`
      : null);
    if (reason) {
      out.skipped.push({ name: nameOf(lead), reason });
      continue;
    }
    if (lead.company_domain) perCompany.set(lead.company_domain, group.add(lead.id));
    approved.push(e);
  }

  // The confirmation screen asks what would happen without doing it.
  if (dryRun) return { ...out, done: approved.length, paused: settings.sending_paused };

  // Email: hand the leads to the matching Instantly campaign, which owns the schedule.
  const byCampaign = new Map<string, Enrollment[]>();
  approved.filter((e) => e.channel === "email").forEach((e) => byCampaign.set(e.campaign_id!, [...(byCampaign.get(e.campaign_id!) ?? []), e]));
  for (const [campaignId, group] of byCampaign) {
    const campaign = campaigns.get(campaignId)!;
    try {
      let created: { index: number; id: string }[] = [];
      if (!isDemo) {
        const payload = group.map((e) => {
          const lead = leads.get(e.lead_id)!;
          const v = mergeVars(lead, campaign, settings);
          return {
            email: lead.email,
            first_name: v.first_name,
            last_name: lead.last_name,
            company_name: v.company,
            job_title: lead.title,
            custom_variables: { hook: v.hook, sector: v.sector, code: v.code, city_or_region: v.city_or_region, booking_link: v.booking_link },
          };
        });
        for (let i = 0; i < payload.length; i += 1000) {
          const res = await instantly.addLeads(campaign.instantly_campaign_id!, payload.slice(i, i + 1000));
          created = created.concat((res.created_leads ?? []).map((c) => ({ ...c, index: c.index + i })));
        }
        await instantly.activate(campaign.instantly_campaign_id!);
      }
      let started = 0;
      for (const [i, e] of group.entries()) {
        const id = created.find((c) => c.index === i)?.id ?? null;
        if (!isDemo && !id) {
          // Instantly leaves out duplicates, blocked and invalid addresses without an error.
          const reason = "Instantly did not accept this address (already in the campaign, blocked or invalid)";
          await db().update("enrollments", { id: e.id }, { last_error: reason });
          out.skipped.push({ name: nameOf(leads.get(e.lead_id)!), reason });
          continue;
        }
        await db().update("enrollments", { id: e.id }, { stage: "started", external_id: id, last_error: null, last_activity_at: now() });
        started++;
        out.done++;
      }
      await db().update("campaigns", { id: campaignId }, { status: "active" });
      await log(actor, "automation.started", "campaign", campaignId, `${started} email lead(s)`);
    } catch (err) {
      group.forEach((e) => out.skipped.push({ name: nameOf(leads.get(e.lead_id)!), reason: (err as Error).message }));
    }
  }

  // LinkedIn: queued for the paced runner (or the manual task list).
  const linkedin = approved.filter((x) => x.channel === "linkedin");
  for (const e of linkedin) {
    await db().update("enrollments", { id: e.id }, { stage: "started", next_action_at: now(), last_activity_at: now() });
    out.done++;
  }
  if (linkedin.length) await log(actor, "automation.started", "channel", "linkedin", `${linkedin.length} LinkedIn lead(s) queued`);
  return out;
}

/** Stops every running sequence for a person (reply on either channel, DND, opt-out). */
export async function stopSequences(leadId: string) {
  const list = await db().list("enrollments", { lead_id: leadId, state: "active" });
  for (const e of list) {
    if (e.channel === "email" && e.external_id && !isDemo) {
      try {
        // Keep their numbers, then free the place in Instantly.
        await instantly.getLead(e.external_id).then(async (l) => saveStats([l], new Map([[l.id, removalReason(l, await getSettings(), true)!]]))).catch(() => undefined);
        await instantly.deleteLead(e.external_id);
        await db().update("enrollments", { id: e.id }, { external_id: null });
      } catch (err) {
        await log("system", "instantly.stop_failed", "lead", leadId, (err as Error).message);
      }
    }
    await db().update("enrollments", { id: e.id }, { state: "stopped", next_action_at: null });
  }
}

export async function markDoNotContact(lead: Lead, reason: string, actor: string) {
  if (lead.email) await suppress("email", lead.email, reason);
  if (lead.public_identifier) await suppress("linkedin", lead.public_identifier, reason);
  await stopSequences(lead.id);
  await db().update("enrollments", { lead_id: lead.id }, { stage: "dnd", state: "stopped", last_activity_at: now() });
  const drafts = await db().list("drafts", { lead_id: lead.id, status: ["pending", "failed"] });
  if (drafts.length) await db().update("drafts", { id: drafts.map((d) => d.id) }, { status: "rejected", decided_by: actor });
  await log(actor, "lead.do_not_contact", "lead", lead.id, reason);
}

/**
 * Takes these cards' people out of their Instantly campaigns, so nothing more is sent.
 * Throws if Instantly refuses, so nobody is removed here while still being emailed there.
 */
export async function removeFromInstantly(cards: Enrollment[]) {
  if (isDemo) return;
  const byCampaign = new Map<string, string[]>();
  for (const e of cards)
    if (e.channel === "email" && e.external_id && e.campaign_id) byCampaign.set(e.campaign_id, [...(byCampaign.get(e.campaign_id) ?? []), e.external_id]);
  for (const [campaignId, ids] of byCampaign) {
    const campaign = await db().get("campaigns", { id: campaignId });
    if (!campaign?.instantly_campaign_id) continue;
    for (let i = 0; i < ids.length; i += 500) await instantly.deleteLeads(campaign.instantly_campaign_id, ids.slice(i, i + 500));
  }
}

/** Instantly may have sent before our next sync has noticed, so ask it directly. */
async function alreadyEmailed(e: Enrollment) {
  const campaign = e.campaign_id ? await db().get("campaigns", { id: e.campaign_id }) : null;
  if (!campaign?.instantly_campaign_id) return false;
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await instantly.listLeads({ campaign: campaign.instantly_campaign_id, starting_after: cursor });
    const item = res.items?.find((i) => i.id === e.external_id);
    if (item) return Boolean(item.timestamp_last_contact);
    cursor = res.next_starting_after;
    if (!cursor) break;
  }
  return false;
}

/** Dragging a card back to Ready undoes the start, but only while nothing has been sent. */
async function cancelStart(e: Enrollment, actor: string) {
  const tooLate = "Something has already been sent, so this card cannot go back to Ready. Move it to Do not disturb to stop it.";
  if (e.stage !== "started" || e.step > 0 || e.state !== "active") throw new Error(tooLate);
  if (e.channel === "email" && e.external_id && !isDemo) {
    if (await alreadyEmailed(e)) throw new Error(tooLate);
    await instantly.deleteLead(e.external_id);
  }
  await db().update("enrollments", { id: e.id }, { stage: "ready", external_id: null, account_id: null, next_action_at: null, last_error: null, retries: 0, last_activity_at: now() });
  await log(actor, "lead.start_cancelled", "lead", e.lead_id, e.channel);
}

export async function moveStage(enrollmentId: string, stage: Stage, actor: string) {
  const e = await db().get("enrollments", { id: enrollmentId });
  if (!e) throw new Error("Card not found.");
  if (e.stage === stage) return;
  if (e.stage === "dnd") throw new Error("This person asked not to be contacted, so they cannot be restarted.");
  if (stage === "dnd") {
    const lead = await db().get("leads", { id: e.lead_id });
    if (lead) await markDoNotContact(lead, "marked do not disturb", actor);
    return;
  }
  if (stage === "ready") return cancelStart(e, actor);
  if (stage === "started") throw new Error("Use Start automation to start a sequence.");
  if (!stagesFor(e.channel).some((s) => s.id === stage)) throw new Error("That column is not on this board.");

  let patch: Partial<Enrollment> = { stage };
  if (stage === "declined") {
    // Only LinkedIn ends here; the email sequence is not affected.
    patch = { stage, connection_status: "declined", state: "stopped", next_action_at: null };
  } else if (PROGRESS_STAGES.includes(stage)) {
    if (e.stage === "ready") throw new Error("Use Start automation first.");
    if (e.channel === "linkedin") {
      // Keep the runner in step with the card, so it never repeats what was done by hand.
      const done = stage === "followup_sent" ? 3 : stage === "message_sent" ? 2 : 1;
      patch = { stage, step: Math.max(e.step, done), connection_status: stage === "request_sent" ? "pending" : "accepted" };
      if (e.stage === "declined") patch.state = "active";
      if (stage === "request_sent") patch.next_action_at = null;
      else if (stage === "accepted" && (patch.state ?? e.state) === "active") patch.next_action_at = firstMessageAt(await getSettings());
    }
  } else {
    await stopSequences(e.lead_id);
    patch.state = "stopped";
  }
  await db().update("enrollments", { id: e.id }, { ...patch, last_activity_at: now() });
  await log(actor, "lead.stage", "lead", e.lead_id, `${e.stage} → ${stage}`);
}
