"use server";

import { run } from "./run";
import { requirePermission } from "../auth";
import { adminClient, db } from "../db";
import { env, integrationStatus, isDemo } from "../env";
import { getSettings, log, now, saveSettings, suppress } from "../core";
import { instantly } from "../integrations/instantly";
import { unipile } from "../integrations/unipile";
import { button, emailShell, esc, mailReady, sendMail } from "../integrations/mailer";
import { draftReply, type AgentReply } from "../integrations/ai";
import { pauseEverything, setCampaignStatus, syncCampaign } from "../services/campaigns";
import { guardrailWarnings } from "../services/replies";
import { extractText } from "../services/documents";
import type { Campaign, Channel, Role, Settings, Suppression } from "../types";

/* --------------------------------------------------------------- Campaigns */

export async function saveCampaign(id: string, patch: Partial<Campaign>) {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    const current = await db().get("campaigns", { id });
    if (!current) throw new Error("Campaign not found.");
    const keys = ["name", "tracking_name", "audience", "service", "one_liner", "default_hook", "sector_default", "code_default", "subjects", "steps", "proof_line", "sender_emails", "daily_limit"] as const;
    const clean: Record<string, unknown> = {};
    for (const k of keys) if (patch[k] !== undefined) clean[k] = patch[k];
    // The tracking name is locked once approved, to keep reports clean.
    if (current.status !== "draft") delete clean.tracking_name;
    await db().update("campaigns", { id }, clean);
    await log(user.name, "campaign.saved", "campaign", id);
    return "Campaign saved. Sync again so Instantly gets the new email copy.";
  });
}

export async function campaignAction(id: string, action: "approve" | "sync" | "pause" | "activate") {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    if (action === "sync") await syncCampaign(id, user.name);
    if (action === "approve") await setCampaignStatus(id, "approved", user.name);
    if (action === "pause") await setCampaignStatus(id, "paused", user.name);
    if (action === "activate") await setCampaignStatus(id, "active", user.name);
    return { sync: "Synced to Instantly.", approve: "Campaign approved.", pause: "Campaign paused.", activate: "Campaign active." }[action];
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

/* ---------------------------------------------------------------- Accounts */

export async function refreshAccounts() {
  return run(async () => {
    await requirePermission("integrations.manage");
    if (isDemo) return "Demo mode uses sample accounts.";
    const status = integrationStatus();
    if (!status.instantly && !status.unipile) throw new Error("Add the Instantly and Unipile keys first.");
    const found: { channel: Channel; external_id: string; name: string; status: string }[] = [];
    if (status.instantly)
      for (const a of (await instantly.listAccounts()).items ?? [])
        found.push({ channel: "email", external_id: a.email, name: `${a.first_name} ${a.last_name}`.trim() || a.email, status: a.status === 1 ? "ok" : a.status === 2 ? "paused" : "error" });
    if (status.unipile)
      for (const a of (await unipile.listAccounts()).items ?? [])
        if (a.type === "LINKEDIN")
          found.push({ channel: "linkedin", external_id: a.id, name: a.name, status: (a.sources ?? []).every((s) => s.status === "OK") ? "ok" : "error" });
    const existing = await db().list("accounts");
    for (const f of found) {
      const hit = existing.find((e) => e.channel === f.channel && e.external_id === f.external_id);
      if (hit) await db().update("accounts", { id: hit.id }, { name: f.name, status: f.status });
      else await db().insert("accounts", [{ ...f, enabled: true, daily_cap: null, cap_date: null, invites_today: 0, messages_today: 0, next_send_after: null, created_at: now() }]);
    }
    return `${found.length} account(s) synced.`;
  });
}

export async function connectLinkedin() {
  return run<string>(async () => {
    const user = await requirePermission("integrations.manage");
    if (isDemo) throw new Error("Connect Supabase and Unipile to add real accounts.");
    if (!env.webhookSecret) throw new Error("Set WEBHOOK_SECRET first.");
    const { url } = await unipile.hostedAuthLink({
      name: user.name,
      notify_url: `${env.appUrl}/api/webhooks/unipile-account?secret=${encodeURIComponent(env.webhookSecret)}`,
      success_redirect_url: `${env.appUrl}/accounts?connected=1`,
    });
    return { message: "Opening the secure LinkedIn connection page.", data: url };
  });
}

export async function toggleAccount(id: string, enabled: boolean) {
  return run(async () => {
    await requirePermission("integrations.manage");
    await db().update("accounts", { id }, { enabled });
    return enabled ? "Account enabled." : "Account disabled.";
  });
}

export async function registerWebhooks() {
  return run(async () => {
    const user = await requirePermission("integrations.manage");
    if (isDemo) throw new Error("Not available in demo mode.");
    if (!env.webhookSecret) throw new Error("Set WEBHOOK_SECRET first.");
    if (!env.appUrl.startsWith("https://")) throw new Error("Set NEXT_PUBLIC_APP_URL to the public https address first.");
    const done: string[] = [];
    let note = "";
    if (integrationStatus().instantly) {
      try {
        await instantly.createWebhook(`${env.appUrl}/api/webhooks/instantly`, env.webhookSecret);
        done.push("Instantly");
      } catch (e) {
        // Instantly webhooks need Hypergrowth; the 10-minute sync covers Growth.
        note = ` Instantly did not accept a webhook (${(e as Error).message.slice(0, 80)}). The scheduled sync keeps email status up to date instead.`;
      }
    }
    if (integrationStatus().unipile) {
      for (const source of ["messaging", "users", "account_status"] as const)
        await unipile.createWebhook(source, `${env.appUrl}/api/webhooks/unipile`, env.webhookSecret);
      done.push("Unipile");
    }
    await log(user.name, "webhooks.registered", "workspace", null, done.join(", "));
    return (done.length ? `Webhooks registered for ${done.join(" and ")}. Run this once only.` : "No webhooks registered.") + note;
  });
}

/* ------------------------------------------------------------- Suppression */

export async function addSuppression(kind: Suppression["kind"], values: string, reason: string) {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    const list = values.split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean);
    if (!list.length) throw new Error("Enter at least one value.");
    for (const v of list) {
      const value = kind === "linkedin" ? v.replace(/^.*linkedin\.com\/in\//i, "").replace(/\/.*$/, "") : v.replace(/^@/, "");
      await suppress(kind, value, reason);
    }
    await log(user.name, "suppression.added", "suppression", null, `${list.length} ${kind}`);
    return `${list.length} added to do-not-contact.`;
  });
}

export async function removeSuppression(id: string) {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    await db().remove("suppression", { id });
    await log(user.name, "suppression.removed", "suppression", id);
    return "Removed.";
  });
}

/* ---------------------------------------------------------------- Settings */

export async function updateSettings(patch: Partial<Settings>) {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    const next = { ...(await getSettings()), ...patch };
    if (next.linkedin_cap_min < 1 || next.linkedin_cap_max > 25 || next.linkedin_cap_min > next.linkedin_cap_max)
      throw new Error("LinkedIn daily caps must be between 1 and 25, with minimum below maximum.");
    if (next.email_daily_limit < 1 || next.email_daily_limit > 100) throw new Error("Email daily limit must be between 1 and 100.");
    const { sending_paused: _ignored, ...rest } = patch;
    await saveSettings(rest);
    await log(user.name, "settings.saved", "workspace", null, Object.keys(rest).join(", "));
    return "Settings saved. Re-sync campaigns if the schedule, limit or signature changed.";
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

/* -------------------------------------------------------------------- Team */

export async function inviteMember(email: string, fullName: string, role: Role) {
  return run<string>(async () => {
    const user = await requirePermission("team.manage");
    if (isDemo) throw new Error("Connect Supabase to invite team members.");
    const { data, error } = await adminClient().auth.admin.generateLink({ type: "invite", email });
    if (error) throw new Error(error.message);
    await db().insert("profiles", [{ id: data.user.id, email, full_name: fullName, role, active: true, created_at: now() }]);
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
