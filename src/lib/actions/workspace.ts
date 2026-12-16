"use server";

import { run } from "./run";
import { requirePermission } from "../auth";
import { adminClient, db } from "../db";
import { env, integrationStatus, isDemo } from "../env";
import { ensurePublicUrl, getSettings, log, now, saveSettings } from "../core";
import { removeFromInstantly } from "../services/automation";
import { instantly } from "../integrations/instantly";
import { button, emailShell, esc, mailReady, sendMail } from "../integrations/mailer";
import { draftReply, type AgentReply } from "../integrations/ai";
import { approveCampaign, pauseEverything, resyncCampaigns, setCampaignStatus, syncCampaign } from "../services/campaigns";
import { runLinkedin } from "../services/linkedin";
import { syncCampaignLeads, syncInbox, syncSentEmails } from "../services/events";
import { recordHeartbeat } from "../services/readiness";
import { freeInstantlySpace, syncContacts } from "../services/instantly-leads";
import { guardrailWarnings } from "../services/replies";
import { extractText } from "../services/documents";
import type { Campaign, Channel, Role, Settings } from "../types";

/* --------------------------------------------------------------- Campaigns */

export async function saveCampaign(id: string, patch: Partial<Campaign>, times?: { from: string; to: string }) {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    const current = await db().get("campaigns", { id });
    if (!current) throw new Error("Campaign not found.");
    const keys = ["name", "tracking_name", "audience", "service", "one_liner", "default_hook", "sector_default", "code_default", "subjects", "steps", "proof_line", "signature", "sender_emails", "daily_limit"] as const;
    const clean: Record<string, unknown> = {};
    for (const k of keys) if (patch[k] !== undefined) clean[k] = patch[k];
    // The name is fixed once the campaign is approved, so reports and Instantly keep matching.
    if (current.status !== "draft") delete clean.tracking_name;
    if (times && times.from >= times.to) throw new Error("The send time must start before it ends.");
    await db().update("campaigns", { id }, clean);
    if (times) await saveSettings({ campaign_times: { ...(await getSettings()).campaign_times, [id]: { from: times.from, to: times.to } } });
    await log(user.name, "campaign.saved", "campaign", id);
    if (!current.instantly_campaign_id) return "Campaign saved.";
    try {
      await syncCampaign(id, user.name);
      return "Campaign saved and sent to Instantly.";
    } catch (e) {
      throw new Error(`Saved here, but Instantly was not updated: ${(e as Error).message}`);
    }
  });
}

export async function campaignAction(id: string, action: "approve" | "sync" | "pause" | "activate") {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    if (action === "sync") await syncCampaign(id, user.name);
    if (action === "approve") await approveCampaign(id, user.name);
    if (action === "pause") await setCampaignStatus(id, "paused", user.name);
    if (action === "activate") await setCampaignStatus(id, "active", user.name);
    return { sync: "Synced to Instantly.", approve: "Campaign approved and synced to Instantly.", pause: "Campaign paused.", activate: "Campaign active." }[action];
  });
}

export async function createCampaign(name: string, audience: string, service: string) {
  return run<string>(async () => {
    const user = await requirePermission("campaigns.manage");
    if (!name.trim() || !service.trim()) throw new Error("Give the campaign a name and the service it offers.");
    const taken = new Set((await db().list("campaigns")).map((c) => c.code));
    // Numbers, so a campaign is never mistaken for one of the lettered services.
    let number = 1;
    while (taken.has(String(number))) number++;
    const code = String(number);
    const [campaign] = await db().insert("campaigns", [{
      code, name: name.trim(), audience: audience.trim(), service: service.trim(), tracking_name: "", one_liner: "", default_hook: "I came across {{company}} and wanted to reach out.",
      sector_default: "", code_default: "", proof_line: "", subjects: ["{{first_name}}, a question about {{company}}"],
      steps: [
        { day: 1, subject: "", body: "Hi {{first_name}},\n\n{{hook}}\n\nWe help with {{service}}. Is that something {{company}} needs support with?\n\n{{sender_signature}}" },
        { day: 4, subject: "", body: "Hi {{first_name}},\n\nJust following up. If {{service}} is on your list this quarter, I am happy to share how we would approach it.\n\n{{sender_signature}}" },
        { day: 10, subject: "", body: "Hi {{first_name}},\n\nI will leave it here. If someone else at {{company}} looks after {{service}}, I would be grateful for a name.\n\n{{sender_signature}}" },
      ],
      sender_emails: [], daily_limit: 20, status: "draft", instantly_campaign_id: null, synced_at: null, created_at: now(),
    }]);
    await log(user.name, "campaign.created", "campaign", campaign.id, name);
    return { message: "Campaign created. Write the emails, then approve and sync.", data: campaign.code };
  });
}

export async function deleteCampaign(id: string) {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    const c = await db().get("campaigns", { id });
    if (!c) throw new Error("Campaign not found.");
    // Its people are taken out of Instantly and off the board; they stay in All leads.
    const cards = await db().list("enrollments", { campaign_id: id });
    await removeFromInstantly(cards);
    if (!isDemo && c.instantly_campaign_id) await instantly.deleteCampaign(c.instantly_campaign_id);
    await db().remove("enrollments", { campaign_id: id });
    await db().remove("campaigns", { id });
    await log(user.name, "campaign.deleted", "campaign", id, `${c.name} (${cards.length} lead(s) removed)`);
    return `Campaign deleted here and in Instantly.${cards.length ? ` ${cards.length} lead(s) are still in All leads.` : ""}`;
  });
}

/* ------------------------------------------------------------- Reply agent */

export async function savePrompt(content: string, note: string) {
  return run(async () => {
    const user = await requirePermission("agent.manage");
    if (content.trim().length < 50) throw new Error("The prompt is too short.");
    const versions = await db().list("prompt_versions");
    await db().update("prompt_versions", { active: true }, { active: false });
    const version = Math.max(0, ...versions.map((v) => v.version)) + 1;
    await db().insert("prompt_versions", [{ version, content, note: note || "Updated", active: true, created_by: user.name, created_at: now() }]);
    await log(user.name, "agent.prompt_saved", "prompt", null, `v${version}`);
    return `Version ${version} is now live on email and LinkedIn.`;
  });
}

export async function activatePrompt(id: string) {
  return run(async () => {
    const user = await requirePermission("agent.manage");
    await db().update("prompt_versions", { active: true }, { active: false });
    const [v] = await db().update("prompt_versions", { id }, { active: true });
    await log(user.name, "agent.prompt_activated", "prompt", id, `v${v?.version}`);
    return `Version ${v?.version} is live.`;
  });
}

export async function testAgent(channel: Channel, history: { direction: "inbound" | "outbound"; body: string }[], prompt: string) {
  return run<AgentReply & { warnings: string[] }>(async () => {
    await requirePermission("agent.manage");
    const s = await getSettings();
    const result = await draftReply({
      model: s.ai_model, prompt, knowledge: await db().list("knowledge_docs", { enabled: true }), channel,
      leadSummary: "Person: Alex Morgan, Mechanical Principal\nCompany: Example Engineering", bookingLink: s.booking_link, history,
    });
    return { message: "Draft generated. Nothing was sent.", data: { ...result, warnings: guardrailWarnings(result.reply) } };
  });
}

export async function uploadDocument(form: FormData) {
  return run(async () => {
    const user = await requirePermission("agent.manage");
    const file = form.get("file");
    const name = String(form.get("name") ?? "");
    let content = String(form.get("text") ?? "");
    if (file instanceof File && file.size) content = await extractText(file);
    if (!content.trim()) throw new Error("No readable text found.");
    const title = name || (file instanceof File && file.size ? file.name : "Note");
    await db().insert("knowledge_docs", [{ name: title, content: content.slice(0, 60_000), enabled: true, created_at: now() }]);
    await log(user.name, "agent.document_added", "document", null, title);
    return content.length > 60_000 ? "Added. The document was long, so only the first 60,000 characters are used." : "Document added to the agent's knowledge.";
  });
}

export async function toggleDocument(id: string, enabled: boolean) {
  return run(async () => {
    await requirePermission("agent.manage");
    await db().update("knowledge_docs", { id }, { enabled });
    return enabled ? "Document enabled." : "Document disabled.";
  });
}

export async function deleteDocument(id: string) {
  return run(async () => {
    await requirePermission("agent.manage");
    await db().remove("knowledge_docs", { id });
    return "Document removed.";
  });
}

/* ---------------------------------------------------------------- Settings */

export async function updateSettings(patch: Partial<Settings>) {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    const previous = await getSettings();
    const next = { ...previous, ...patch };
    if (next.linkedin_cap_min < 1 || next.linkedin_cap_max > 50 || next.linkedin_cap_min > next.linkedin_cap_max)
      throw new Error("LinkedIn daily caps must be between 1 and 50, with minimum below maximum.");
    if (next.linkedin_messages_per_day < 1 || next.linkedin_messages_per_day > 100) throw new Error("LinkedIn messages per day must be between 1 and 100.");
    if (next.linkedin_gap_min < 5 || next.linkedin_gap_min > next.linkedin_gap_max) throw new Error("The gap between LinkedIn actions must be at least 5 minutes, with minimum below maximum.");
    if (next.window_start >= next.window_end) throw new Error("The sending window must open before it closes.");
    if (next.email_daily_limit < 1 || next.email_daily_limit > 100) throw new Error("Email daily limit must be between 1 and 100.");
    if (next.nurture_days < 1 || next.nurture_days > 365) throw new Error("Come back to “not now” replies after 1 to 365 days.");
    if (next.email_after_linkedin_days < 0 || next.email_after_linkedin_days > 30) throw new Error("The wait after a LinkedIn invite must be 0 to 30 days.");
    if (!(next.linkedin_first_message_hours >= 0 && next.linkedin_first_message_hours <= 168)) throw new Error("Hours before the first LinkedIn message must be 0 to 168.");
    if (!(next.cleanup_after_days >= 0 && next.cleanup_after_days <= 30)) throw new Error("Keep finished contacts for 0 to 30 days.");
    const { sending_paused: _ignored, ...rest } = patch;
    await saveSettings(rest);
    await log(user.name, "settings.saved", "workspace", null, Object.keys(rest).join(", "));
    if ("email_daily_limit" in rest && rest.email_daily_limit !== previous.email_daily_limit) await log(user.name, "limit.changed", "workspace", null, `Daily email limit ${previous.email_daily_limit} to ${rest.email_daily_limit}`);
    const affectsEmail = ["window_start", "window_end", "send_days", "timezone", "email_daily_limit", "owner_name", "track_opens", "track_clicks"] as const;
    const changed = affectsEmail.some((k) => k in rest && JSON.stringify(rest[k]) !== JSON.stringify(previous[k]));
    const failed = changed ? await resyncCampaigns(user.name) : [];
    return failed.length ? `Saved. Instantly was not updated for ${failed.join("; ")}` : "Settings saved.";
  });
}

export async function setSending(paused: boolean) {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    if (paused) await pauseEverything(user.name, "kill switch");
    else {
      await saveSettings({ sending_paused: false });
      await log(user.name, "sending.resumed", "workspace");
    }
    return paused ? "All sending is paused." : "Sending is on. Paused campaigns must be re-activated one by one.";
  });
}

/** Does one round of the background work now instead of waiting for the timer. */
export async function runNow() {
  return run(async () => {
    await requirePermission("automation.run");
    if (isDemo) return "Demo mode never contacts anyone.";
    await recordHeartbeat();
    const status = integrationStatus();
    const problems: string[] = [];
    const attempt = async <T,>(label: string, job: () => Promise<T>) => job().catch((e: Error) => void problems.push(`${label}: ${e.message}`));
    if (status.instantly) await attempt("Email", () => syncInbox().then(() => syncSentEmails()).then(syncCampaignLeads).then(syncContacts));
    const linkedin = status.unipile ? await attempt("LinkedIn sending", runLinkedin) : undefined;
    const sent = linkedin && "sent" in linkedin ? `${linkedin.sent} LinkedIn action(s) sent.` : linkedin && "skipped" in linkedin ? `LinkedIn: ${linkedin.skipped}.` : "";
    return [problems.length ? problems.join("; ") : "Checked for replies and updates.", sent].filter(Boolean).join(" ");
  });
}

/* -------------------------------------------------------- Instantly contacts */

export async function freeInstantly(leadId?: string) {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    if (isDemo) return "Demo mode never contacts anyone.";
    // Replies first, so nobody is removed with their answer still unread here.
    await syncInbox().then(() => syncSentEmails());
    const { removed, failed } = await freeInstantlySpace(user.name, leadId ? [leadId] : undefined);
    if (failed) throw new Error(`Removed ${removed}. Instantly refused ${failed}; they will be tried again.`);
    return removed ? `${removed} contact(s) removed from Instantly.` : "Nobody is ready to be removed yet.";
  });
}

/* -------------------------------------------------------------------- Team */

export async function inviteMember(email: string, fullName: string, role: Role) {
  return run<string>(async () => {
    const user = await requirePermission("team.manage");
    if (isDemo) throw new Error("Connect Supabase to invite team members.");
    const { data, error } = await adminClient().auth.admin.generateLink({ type: "invite", email });
    if (error) throw new Error(error.message);
    await db().insert("profiles", [{ id: data.user.id, email, full_name: fullName, role, active: true, created_at: now() }]);
    await ensurePublicUrl();
    const link = `${env.appUrl}/auth/confirm?token_hash=${data.properties.hashed_token}&type=invite`;
    await log(user.name, "team.invited", "profile", data.user.id, `${email} as ${role}`);
    if (!mailReady()) return { message: "Invite created. Email is not configured, so copy this link to them.", data: link };
    await sendMail(email, "You have been invited to Ecomatrix Outreach", emailShell("Set up your account", `<p style="font-size:14px">${esc(user.name)} invited you.</p>${button(link, "Accept invitation")}`));
    return { message: `Invitation emailed to ${email}.`, data: "" };
  });
}

export async function updateMember(id: string, patch: { role?: Role; active?: boolean }) {
  return run(async () => {
    const user = await requirePermission("team.manage");
    if (id === user.id) throw new Error("You cannot change your own access.");
    await db().update("profiles", { id }, patch);
    await log(user.name, "team.updated", "profile", id, JSON.stringify(patch));
    return "Updated.";
  });
}
