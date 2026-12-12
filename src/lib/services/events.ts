import "server-only";
import { timingSafeEqual } from "node:crypto";
import { db, UniqueViolation } from "../db";
import { env } from "../env";
import { ensurePublicUrl, getSettings, log, now, suppress } from "../core";
import { instantly, type InstantlyEmail } from "../integrations/instantly";
import { reportError } from "./errors";
import { emailShell, esc, mailReady, sendMail } from "../integrations/mailer";
import { classifyInbound } from "../integrations/ai";
import { ingestInbound } from "./replies";
import { markDoNotContact, stopSequences } from "./automation";
import { pauseEverything } from "./campaigns";

export function secretMatches(given: string | null, expected: string) {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Stores the raw event once; returns false for a redelivery that already succeeded. */
export async function recordEvent(provider: string, eventKey: string, payload: unknown) {
  try {
    await db().insert("webhook_events", [{ provider, event_key: eventKey, payload, error: null, created_at: now() }]);
    return true;
  } catch (e) {
    if (!(e instanceof UniqueViolation)) throw e;
    const prior = await db().get("webhook_events", { event_key: eventKey });
    return Boolean(prior?.error);
  }
}

const stripQuoted = (t: string) => t.split(/\n(?:On .+wrote:|-{2,}\s*Original Message|From: .+)\s*\n?/i)[0].trim() || t.trim();
const htmlToText = (h: string) => h.replace(/<div><br\s*\/?><\/div>/gi, "\n").replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

const MACHINE_SENDER = /no-?reply|do-?not-?reply|mailer-daemon|postmaster|newsletter|^(enews|news|notifications?|invitations|support|billing)@/;
const PUBLIC_DOMAINS = ["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com"];

/**
 * Whether mail from someone we have never contacted deserves a drafted answer. A mailbox
 * also receives newsletters, security codes, colleagues and months-old mail.
 */
async function isNewEnquiry(m: InstantlyEmail, from: string) {
  if (MACHINE_SENDER.test(from)) return false;
  const domain = from.split("@")[1];
  if (!PUBLIC_DOMAINS.includes(domain) && domain === m.eaccount?.split("@")[1]?.toLowerCase()) return false;
  if (m.timestamp_email && Date.now() - Date.parse(m.timestamp_email) > 24 * 3600_000) return false;
  // Pausing a mailbox in the app also stops it taking new enquiries.
  if ((await db().get("accounts", { channel: "email", external_id: m.eaccount }))?.status !== "ok") return false;
  return genuineEnquiry(m, from);
}

/**
 * The AI reads the mail and says whether a real person is asking us something. The verdict is
 * remembered, so each email is judged once. If the AI is unreachable the email is left for the next check.
 */
async function genuineEnquiry(m: InstantlyEmail, from: string) {
  const key = `classified:${m.id}`;
  const prior = await db().get("webhook_events", { event_key: key });
  if (prior) return (prior.payload as { genuine?: boolean }).genuine === true;
  const text = stripQuoted(m.body?.text || htmlToText(m.body?.html || ""));
  const verdict = await classifyInbound({ model: (await getSettings()).ai_model, from, subject: m.subject ?? "", body: text }).catch(() => null);
  if (!verdict) return false; // not remembered, so it is judged again next time
  await recordEvent("classifier", key, verdict).catch(() => undefined);
  if (!verdict.genuine) await log("system", "inbound.ignored", "email", null, `${from}: ${verdict.kind}. ${verdict.reason}`.slice(0, 300));
  return verdict.genuine;
}

export async function ingestInstantlyEmail(m: InstantlyEmail) {
  const from = (m.from_address_email || m.lead || "").toLowerCase();
  if (!from || from === m.eaccount?.toLowerCase()) return;
  const sender = (m.lead || from).toLowerCase();
  if (!m.campaign_id && !(await db().get("leads", { email: sender })) && !(await isNewEnquiry(m, sender))) return;
  await ingestInbound({
    channel: "email",
    externalId: m.id,
    email: sender,
    subject: m.subject,
    text: stripQuoted(m.body?.text || htmlToText(m.body?.html || "")),
    threadRef: m.thread_id,
    accountRef: m.eaccount,
    fromCampaign: Boolean(m.campaign_id),
  });
}

export interface InstantlyEvent {
  event_type: string;
  timestamp?: string;
  lead_email?: string;
  email?: string;
  email_id?: string;
  email_account?: string;
  campaign_id?: string;
}

export async function handleInstantlyEvent(ev: InstantlyEvent) {
  const email = (ev.lead_email || ev.email || "").toLowerCase();
  const lead = email ? await db().get("leads", { email }) : null;
  const enrollment = lead ? await db().get("enrollments", { lead_id: lead.id, channel: "email" }) : null;

  switch (ev.event_type) {
    case "email_sent":
      if (enrollment && ["started", "contacted"].includes(enrollment.stage)) {
        await db().update("enrollments", { id: enrollment.id }, { stage: "contacted", step: enrollment.step + 1, last_activity_at: now() });
        await log("system", "email.sent", "lead", lead!.id, ev.email_account ?? "");
      }
      break;
    case "reply_received":
      // The webhook carries a summary; fetch the stored email so the reply can be threaded.
      await syncInbox();
      break;
    case "email_bounced":
      if (lead) {
        await db().update("leads", { id: lead.id }, { email_status: "invalid" });
        await suppress("email", email, "bounced");
        await stopSequences(lead.id);
        await log("system", "email.bounced", "lead", lead.id);
        await checkBounceRate();
      }
      break;
    case "lead_unsubscribed":
      if (lead) await markDoNotContact(lead, "unsubscribed", "system");
      break;
    case "lead_meeting_booked":
      if (enrollment) await db().update("enrollments", { id: enrollment.id }, { stage: "meeting", state: "stopped", last_activity_at: now() });
      break;
    case "campaign_completed":
      break;
    case "account_error":
      await alert("A sending mailbox reported an error", `Mailbox ${ev.email_account ?? "unknown"} has a problem in Instantly.`);
      break;
  }
}

/** Copies what Instantly has sent into each person's conversation. */
export async function syncSentEmails(address?: string) {
  const { items } = await instantly.listEmails(address);
  let added = 0;
  for (const m of [...(items ?? [])].reverse()) {
    if ((m.ue_type !== 1 && m.ue_type !== 3) || !m.lead) continue;
    if (await db().get("messages", { external_id: m.id })) continue;
    const lead = await db().get("leads", { email: m.lead.toLowerCase() });
    if (!lead) continue;
    try {
      await db().insert("messages", [{
        lead_id: lead.id, channel: "email", direction: "outbound", subject: m.subject ?? "",
        body: (m.body?.text || htmlToText(m.body?.html || "")).trim().slice(0, 20000),
        external_id: m.id, thread_ref: m.thread_id, account_ref: m.eaccount, author: m.ue_type === 1 ? "sequence" : "human",
        created_at: m.timestamp_email ?? now(),
      }]);
      added++;
    } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
    }
  }
  return added;
}

/** Picks up replies and brand-new inbound mail from the Instantly unibox. */
export async function syncInbox() {
  const { items } = await instantly.listReceived(30);
  const all = items ?? [];
  // One query tells us which of these we already hold, so a quiet inbox costs almost nothing.
  const seen = new Set(all.length ? (await db().list("messages", { external_id: all.map((m) => m.id) })).map((m) => m.external_id) : []);
  const fresh = all.filter((m) => !seen.has(m.id));
  for (const m of fresh.reverse()) await ingestInstantlyEmail(m);
  return fresh.length;
}

/**
 * Sent, bounced and unsubscribed status read straight from Instantly. Webhooks need the
 * Hypergrowth plan, so on Growth this polling is what keeps the board accurate.
 */
export async function syncCampaignLeads() {
  const campaigns = (await db().list("campaigns", { status: "active" })).filter((c) => c.instantly_campaign_id);
  let updated = 0;
  for (const campaign of campaigns) {
    const open = await db().list("enrollments", { campaign_id: campaign.id, channel: "email", state: "active" });
    if (!open.length) continue;
    const leads = await db().list("leads", { id: open.map((e) => e.lead_id) });
    const byEmail = new Map(open.map((e) => [leads.find((l) => l.id === e.lead_id)?.email, e]));
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await instantly.listLeads({ campaign: campaign.instantly_campaign_id!, starting_after: cursor });
      for (const item of res.items ?? []) {
        const email = item.email?.toLowerCase();
        const e = email ? byEmail.get(email) : undefined;
        if (!e || e.stage === "ready") continue;
        const type =
          item.status === -1 ? "email_bounced"
          : item.status === -2 ? "lead_unsubscribed"
          : item.timestamp_last_contact && Date.parse(item.timestamp_last_contact) > Date.parse(e.last_activity_at) ? "email_sent"
          : null;
        if (!type) continue;
        await handleInstantlyEvent({ event_type: type, lead_email: email });
        updated++;
      }
      cursor = res.next_starting_after;
      if (!cursor) break;
    }
  }
  return updated;
}

export async function alert(subject: string, text: string) {
  const s = await getSettings();
  await log("system", "alert", "workspace", null, `${subject}: ${text}`);
  await reportError({ what: subject, message: text, where: "Alert" });
  if (!mailReady() || !s.owner_email) return;
  await ensurePublicUrl();
  await sendMail(s.owner_email, subject, emailShell(subject, `<p style="font-size:14px">${esc(text)}</p><p><a href="${env.appUrl}/dashboard">Open the dashboard</a></p>`));
}

export async function bounceStats() {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const recent = (await db().list("activity", { action: ["email.sent", "email.bounced"] }, { orderBy: "created_at", desc: true, limit: 5000 })).filter((a) => a.created_at >= since);
  const bounced = recent.filter((a) => a.action === "email.bounced").length;
  const sent = recent.length - bounced;
  return { sent, bounced, rate: sent ? (bounced / sent) * 100 : 0 };
}

/** Auto-pause above the bounce threshold (needs a minimum sample so one bounce is not 100%). */
export async function checkBounceRate() {
  const s = await getSettings();
  if (s.sending_paused) return;
  const { sent, bounced, rate } = await bounceStats();
  if (bounced >= 2 && sent >= 20 && rate > s.bounce_threshold) {
    await pauseEverything("system", `bounce rate ${rate.toFixed(1)}%`);
    await alert("All sending paused", `Bounce rate over the last 7 days is ${rate.toFixed(1)}% (${bounced} of ${sent}).`);
  }
}

export async function runGuardrails() {
  await checkBounceRate();
  const old = new Date(Date.now() - 21 * 86400_000).toISOString();
  const pending = (await db().list("enrollments", { channel: "linkedin", connection_status: "pending" })).filter((e) => e.last_activity_at < old);
  for (const e of pending) await db().update("enrollments", { id: e.id }, { state: "stopped", last_error: "Invitation pending for more than 21 days" });
  const stuck = await db().list("drafts", { status: "sending" });
  for (const d of stuck.filter((x) => x.created_at < new Date(Date.now() - 3600_000).toISOString()))
    await db().update("drafts", { id: d.id, status: "sending" }, { status: "failed", error: "Sending was interrupted. Check the thread before retrying." });
  return { stalePending: pending.length };
}
