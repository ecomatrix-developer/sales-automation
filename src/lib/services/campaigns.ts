import "server-only";
import { db } from "../db";
import { isDemo } from "../env";
import { getSettings, log, now, saveSettings } from "../core";
import { emailHtml } from "../merge";
import { instantly, type CampaignPayload } from "../integrations/instantly";
import type { Campaign, Settings } from "../types";

/** Our merge fields → Instantly variables. Per-lead values travel as custom variables. */
function toInstantly(text: string, s: Settings, campaign: Campaign) {
  return text
    .replace(/\{\{sender_signature\}\}/g, campaign.signature || s.owner_name)
    .replace(/\{\{first_name\}\}/g, "{{firstName}}")
    .replace(/\{\{company\}\}/g, "{{companyName}}")
    .replace(/\{\{service\}\}/g, campaign.service)
    // Instantly knows nothing about these two, so they are filled in before the copy leaves.
    .replace(/\{\{campaign_one_liner\}\}/g, campaign.one_liner || campaign.service)
    .replace(/\{\{proof_line\}\}/g, campaign.proof_line || "we can share examples of similar work.")
    .replace(/\{\{last_name\}\}/g, "{{lastName}}");
}

export function campaignChecks(c: Campaign, s: Settings): string[] {
  const issues: string[] = [];
  if (!c.steps.length) issues.push("Add at least one email step.");
  if (!c.subjects.filter(Boolean).length) issues.push("Add a subject line for email 1.");
  if (!c.sender_emails.length) issues.push("Choose at least one sending mailbox.");
  if (!s.send_days.length) issues.push("Tick at least one sending day on the Automation page.");
  if (c.steps[0] && /\{\{booking_link\}\}|https?:\/\//.test(c.steps[0].body)) issues.push("Email 1 must not contain links.");
  if (!s.booking_link && c.steps.some((x) => x.body.includes("{{booking_link}}"))) issues.push("Replace {{booking_link}} in the emails with your actual link.");
  if (c.steps.some((x, i) => i > 0 && x.day <= c.steps[i - 1].day)) issues.push("Each step needs a later day than the one before.");
  return issues;
}

/** The hours this campaign sends in: its own, or the workspace window. */
export const sendTimes = (c: Pick<Campaign, "id">, s: Settings) => s.campaign_times[c.id] ?? { from: s.window_start, to: s.window_end };

export function campaignPayload(c: Campaign, s: Settings): CampaignPayload {
  const tracked = s.track_opens || s.track_clicks;
  return {
    name: c.tracking_name || `${c.code} ${c.name}`,
    campaign_schedule: {
      schedules: [{ name: "Business hours", timing: sendTimes(c, s), days: Object.fromEntries(s.send_days.map((d) => [String(d), true])), timezone: s.timezone }],
    },
    sequences: [{
      steps: c.steps.map((step, i) => ({
        type: "email" as const,
        // Instantly's delay is the wait after this step before the next one.
        delay: c.steps[i + 1] ? c.steps[i + 1].day - step.day : 0,
        // Counted in days, so follow-ups go in the send window, not 24 hours to the minute after the last one.
        delay_unit: "days" as const,
        // An empty subject on follow-ups keeps them in the same thread.
        variants: (i === 0 ? c.subjects.filter(Boolean) : [""]).map((subject) => ({
          subject: toInstantly(subject, s, c),
          body: emailHtml(toInstantly(step.body, s, c)),
        })),
      })),
    }],
    email_list: c.sender_emails,
    daily_limit: Math.min(c.daily_limit, s.email_daily_limit),
    stop_on_reply: true,
    stop_on_auto_reply: true,
    // Opens and clicks can only be counted in HTML email.
    text_only: !tracked,
    open_tracking: s.track_opens,
    link_tracking: s.track_clicks,
    insert_unsubscribe_header: true,
  };
}

export async function syncCampaign(id: string, actor: string) {
  const c = await db().get("campaigns", { id });
  if (!c) throw new Error("Campaign not found.");
  const s = await getSettings();
  const issues = campaignChecks(c, s);
  if (issues.length) throw new Error(issues.join(" "));

  const payload = campaignPayload(c, s);

  let instantlyId = c.instantly_campaign_id;
  if (isDemo) instantlyId ??= `demo-instantly-${c.code}`;
  else if (instantlyId) await instantly.updateCampaign(instantlyId, payload);
  else instantlyId = (await instantly.createCampaign(payload)).id;

  await db().update("campaigns", { id }, { instantly_campaign_id: instantlyId, synced_at: now() });
  await log(actor, "campaign.synced", "campaign", id, payload.name);
}

export async function setCampaignStatus(id: string, status: Campaign["status"], actor: string) {
  const c = await db().get("campaigns", { id });
  if (!c) throw new Error("Campaign not found.");
  if (status === "active" && (await getSettings()).sending_paused) throw new Error("All sending is paused in Settings.");
  if (!isDemo && c.instantly_campaign_id) {
    if (status === "paused") await instantly.pause(c.instantly_campaign_id);
    if (status === "active") await instantly.activate(c.instantly_campaign_id);
  }
  await db().update("campaigns", { id }, { status });
  await log(actor, `campaign.${status}`, "campaign", id, c.name);
}

/** Approval covers copy that can really be sent, so it checks and uploads in one step. */
export async function approveCampaign(id: string, actor: string) {
  await syncCampaign(id, actor);
  await setCampaignStatus(id, "approved", actor);
}

/** After a change to the schedule, sender name or limit, Instantly needs the new version. */
export async function resyncCampaigns(actor: string) {
  const failed: string[] = [];
  for (const c of await db().list("campaigns")) {
    if (!c.instantly_campaign_id) continue;
    try {
      await syncCampaign(c.id, actor);
    } catch (e) {
      failed.push(`${c.code}: ${(e as Error).message}`);
    }
  }
  return failed;
}

/** Kill switch: stops LinkedIn and replies immediately and pauses every Instantly campaign. */
export async function pauseEverything(actor: string, reason: string) {
  await saveSettings({ sending_paused: true });
  for (const c of await db().list("campaigns", { status: "active" })) {
    try {
      await setCampaignStatus(c.id, "paused", actor);
    } catch (e) {
      await log("system", "campaign.pause_failed", "campaign", c.id, (e as Error).message);
    }
  }
  await log(actor, "sending.paused", "workspace", null, reason);
}
