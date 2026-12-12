import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db, UniqueViolation } from "../db";
import { env, isDemo } from "../env";
import { ensurePublicUrl, getSettings, log, now, suppress, suppressionReason } from "../core";
import { draftReply, type AgentReply } from "../integrations/ai";
import { instantly } from "../integrations/instantly";
import { unipile } from "../integrations/unipile";
import { button, emailShell, esc, mailReady, sendMail } from "../integrations/mailer";
import { upsertLeads } from "./leads";
import { emailHtml } from "../merge";
import { markDoNotContact, stopSequences } from "./automation";
import { recordSent } from "./linkedin";
import { sendFromMailbox } from "./mailbox-smtp";
import { LABELS, type Channel, type Draft, type Lead, type Message, type Stage } from "../types";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export interface Inbound {
  channel: Channel;
  externalId: string;
  text: string;
  subject?: string;
  email?: string;
  providerId?: string;
  publicIdentifier?: string | null;
  senderName?: string;
  threadRef?: string | null;
  accountRef?: string | null;
  /** The message answers one of our campaigns, even if the sender address is new to us. */
  fromCampaign?: boolean;
}

async function findLead(m: Inbound): Promise<Lead | null> {
  if (m.email) return db().get("leads", { email: m.email.toLowerCase() });
  if (m.providerId) {
    const byId = await db().get("leads", { provider_id: m.providerId });
    if (byId) return byId;
  }
  return m.publicIdentifier ? db().get("leads", { public_identifier: m.publicIdentifier }) : null;
}

/** Entry point for every reply and every new inquiry, on both channels. */
export async function ingestInbound(m: Inbound) {
  if (!m.text.trim()) return;
  if (await db().get("messages", { external_id: m.externalId })) return;

  let lead = await findLead(m);
  const settings = await getSettings();
  if (!lead) {
    if (!settings.draft_for_inbound && !m.fromCampaign) return;
    const { created } = await upsertLeads(
      [{ email: m.email, full_name: m.senderName || m.email?.split("@")[0] || "Unknown", provider_id: m.providerId, linkedin_url: m.publicIdentifier ? `https://www.linkedin.com/in/${m.publicIdentifier}` : "" }],
      "inbound",
    );
    lead = created[0] ?? (await findLead(m));
    if (!lead) return;
  }

  let message: Message;
  try {
    [message] = await db().insert("messages", [{
      lead_id: lead.id, channel: m.channel, direction: "inbound", subject: m.subject ?? "", body: m.text.slice(0, 20000),
      external_id: m.externalId, thread_ref: m.threadRef ?? null, account_ref: m.accountRef ?? null, author: "lead", created_at: now(),
    }]);
  } catch (e) {
    if (e instanceof UniqueViolation) return; // duplicate webhook delivery
    throw e;
  }

  // Any reply on either channel stops both sequences, before anything else can fail.
  await stopSequences(lead.id);
  const enrollment = await db().get("enrollments", { lead_id: lead.id, channel: m.channel });
  if (enrollment) {
    await db().update("enrollments", { id: enrollment.id }, { last_activity_at: now(), ...(m.threadRef && m.channel === "linkedin" ? { chat_id: m.threadRef } : {}) });
  }
  await log("system", "reply.received", "lead", lead.id, `${m.channel}: ${m.text.slice(0, 120)}`);

  if (enrollment?.stage === "dnd" || (await suppressionReason(lead))) return;
  await createDraft(lead, message);
}

const history = (leadId: string, channel: Channel) => db().list("messages", { lead_id: leadId, channel }, { orderBy: "created_at" });

const summary = (l: Lead) =>
  `Person: ${l.first_name} ${l.last_name}${l.title ? `, ${l.title}` : ""}\nCompany: ${l.company || "unknown"}${l.city ? ` (${l.city}, ${l.country})` : ""}`;

export async function runAgent(lead: Lead, channel: Channel, messages: { direction: "inbound" | "outbound"; body: string }[], revise?: { current: string; instruction: string }): Promise<AgentReply> {
  const settings = await getSettings();
  const prompt = await db().get("prompt_versions", { active: true });
  const knowledge = await db().list("knowledge_docs", { enabled: true });
  return draftReply({
    model: settings.ai_model, prompt: prompt?.content ?? "", knowledge, channel, leadSummary: summary(lead),
    bookingLink: settings.booking_link, history: messages.slice(-20), revise,
  });
}

/** Client names, prices and claims the build spec forbids. Shown to the reviewer as warnings. */
export function guardrailWarnings(text: string): string[] {
  const rules: [RegExp, string][] = [
    [/in[- ]house cfd/i, "Mentions an in-house CFD team."],
    [/eco matrix solutions/i, "Uses the old company name."],
    [/\b(SMS|Rathco)\b/, "May name a client."],
    [/(\$|CAD |USD )\s?\d|\d+\s?(dollars|per hour|\/hr)/i, "Mentions a price."],
    [/\bfree (pilot|trial|of charge|work)\b/i, "Offers free work."],
  ];
  return rules.filter(([re]) => re.test(text)).map(([, msg]) => msg);
}

const stageFor: Partial<Record<AgentReply["label"], Stage>> = {
  interested: "positive", question: "positive", not_now: "neutral", referral: "neutral",
  needs_human: "neutral", out_of_office: "out_of_office", not_interested: "negative",
};

async function createDraft(lead: Lead, message: Message) {
  let result: AgentReply;
  try {
    result = await runAgent(lead, message.channel, await history(lead.id, message.channel));
  } catch (e) {
    result = { label: "needs_human", sentiment: "neutral", meeting_booked: false, subject: "", reply: "", reasoning: `AI error: ${(e as Error).message.slice(0, 200)}`, return_date: "", referral_name: "", referral_email: "", referral_title: "" };
  }

  if (result.label === "unsubscribe") {
    await markDoNotContact(lead, "opted out by reply", "system");
    return;
  }
  const stage = result.meeting_booked ? "meeting" : stageFor[result.label];
  if (stage) await db().update("enrollments", { lead_id: lead.id, channel: message.channel }, { stage, last_activity_at: now() });
  await followUpFor(lead, message, result);
  if (result.label === "out_of_office") return;

  const older = await db().list("drafts", { lead_id: lead.id, channel: message.channel, status: ["pending", "failed"] });
  if (older.length) await db().update("drafts", { id: older.map((d) => d.id) }, { status: "superseded" });

  const token = randomBytes(32).toString("base64url");
  const [draft] = await db().insert("drafts", [{
    lead_id: lead.id, channel: message.channel, message_id: message.id, label: result.label, sentiment: result.sentiment,
    reasoning: result.reasoning, subject: message.channel === "email" ? result.subject || `Re: ${message.subject}` : "",
    body: result.reply, status: "pending", warnings: guardrailWarnings(result.reply), history: [],
    token_hash: hash(token), token_expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
    decided_by: null, sent_at: null, error: null, created_at: now(),
  }]);
  await log("system", "reply.drafted", "lead", lead.id, `${LABELS[result.label]}: waiting for approval`);
  await alertOwner(lead, message, draft, token);
}

/**
 * Every kind of reply has a next step. "Not now" and out-of-office come back as a dated follow-up in My day,
 * and a referral becomes a new contact linked to whoever pointed us to them.
 */
async function followUpFor(lead: Lead, message: Message, result: AgentReply) {
  const settings = await getSettings();
  const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
  const name = `${lead.first_name} ${lead.last_name}`.trim();
  try {
    if (result.label === "not_now") {
      await db().update("leads", { id: lead.id }, { follow_up_at: inDays(settings.nurture_days), follow_up_note: "Said not now. Check back." });
    } else if (result.label === "out_of_office") {
      const back = /^\d{4}-\d{2}-\d{2}$/.test(result.return_date) ? Date.parse(`${result.return_date}T09:00:00Z`) + 86400_000 : null;
      await db().update("leads", { id: lead.id }, {
        follow_up_at: back && back > Date.now() ? new Date(back).toISOString() : inDays(7),
        follow_up_note: result.return_date ? `Out of office until ${result.return_date}. Restart the sequence.` : "Out of office. Restart the sequence.",
      });
    } else if (result.label === "referral") {
      const email = result.referral_email.trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && result.referral_name.trim()) {
        const out = await upsertLeads([{ email, full_name: result.referral_name.trim(), title: result.referral_title, company: lead.company, website: lead.website, country: lead.country, city: lead.city, notes: `Referred by ${name} (${lead.email ?? "no email"}).` }], "inbound");
        await log("system", "lead.referral_created", "lead", lead.id, `${result.referral_name} <${email}>${out.created.length ? "" : " (already known)"}`);
        await db().update("leads", { id: lead.id }, { follow_up_note: `Referred us to ${result.referral_name}.` });
      } else {
        await db().update("leads", { id: lead.id }, { follow_up_at: inDays(2), follow_up_note: result.referral_name ? `Pointed us to ${result.referral_name}, no email given. Find it and add them.` : "Asked us to talk to someone else, no name given." });
      }
    }
  } catch (e) {
    await log("system", "followup.failed", "lead", lead.id, (e as Error).message);
  }
  void message;
}

async function alertOwner(lead: Lead, message: Message, draft: Draft, token: string) {
  const settings = await getSettings();
  const hot = ["interested", "question", "needs_human"].includes(draft.label);
  if (!settings.owner_email || (!hot && !settings.alert_all_replies) || !mailReady() || isDemo) return;
  await ensurePublicUrl();
  const url = `${env.appUrl}/approve/${token}`;
  const box = (t: string) => `<div style="white-space:pre-wrap;background:#f5f7fc;border:1px solid #e2e7f3;border-radius:10px;padding:14px;font-size:14px;line-height:1.5">${esc(t)}</div>`;
  const name = `${lead.first_name} ${lead.last_name}`.trim();
  try {
    await sendMail(
      settings.owner_email,
      `${hot ? "Hot lead" : "New reply"}: ${name}${lead.company ? `, ${lead.company}` : ""} (${message.channel})`,
      emailShell(
        `${LABELS[draft.label]} reply on ${message.channel === "email" ? "email" : "LinkedIn"}`,
        `<p style="font-size:14px"><b>${esc(name)}</b> · ${esc(lead.title)} · ${esc(lead.company)}<br>Sentiment: ${draft.sentiment}. ${esc(draft.reasoning)}</p>
         <p style="font-size:12px;color:#6b7390;margin-bottom:6px">Their message</p>${box(message.body)}
         <p style="font-size:12px;color:#6b7390;margin-bottom:6px">Drafted reply (not sent)</p>${box(draft.body || "No draft. Please write the reply in the app.")}
         <p style="margin-top:18px">${draft.body ? button(`${url}?intent=send`, "Send reply", "#1d7a4f") : ""}${button(`${env.appUrl}/inbox?draft=${draft.id}`, "Edit in app")}${button(`${url}?intent=reject`, "Reject", "#a63d36")}</p>
         <p style="font-size:12px;color:#6b7390">Each button opens this reply with one tap to confirm. Nothing is sent until you tap it. Links expire in 7 days.</p>`,
      ),
    );
  } catch (e) {
    await log("system", "alert.failed", "lead", lead.id, (e as Error).message);
  }
}

export async function draftByToken(token: string): Promise<Draft | null> {
  const draft = await db().get("drafts", { token_hash: hash(token) });
  if (!draft || !draft.token_expires_at || draft.token_expires_at < now()) return null;
  return draft;
}

export async function saveDraft(id: string, body: string, subject: string, by: string, instruction = "edited by hand") {
  const draft = await db().get("drafts", { id });
  if (!draft || !["pending", "failed"].includes(draft.status)) throw new Error("This draft can no longer be edited.");
  if (body === draft.body && subject === draft.subject) return;
  const entry = { at: now(), by, instruction, body: draft.body };
  await db().update("drafts", { id, status: draft.status }, { body, subject, warnings: guardrailWarnings(body), history: [...draft.history, entry].slice(-20) });
}

export async function rewriteDraft(id: string, instruction: string, current: string, by: string) {
  const draft = await db().get("drafts", { id });
  if (!draft) throw new Error("Draft not found.");
  const lead = await db().get("leads", { id: draft.lead_id });
  if (!lead) throw new Error("Lead not found.");
  const result = await runAgent(lead, draft.channel, await history(lead.id, draft.channel), { current, instruction });
  if (!result.reply) throw new Error("The AI did not return a rewrite. Try a different instruction.");
  await saveDraft(id, result.reply, draft.subject, by, `AI: ${instruction}`);
}

export async function rejectDraft(id: string, by: string) {
  const [done] = await db().update("drafts", { id, status: ["pending", "failed"] }, { status: "rejected", decided_by: by });
  if (!done) throw new Error("This draft was already handled.");
  await log(by, "reply.rejected", "lead", done.lead_id, done.channel);
}

/** The only path that sends a reply. Always called from a human click. */
export async function sendDraft(id: string, by: string) {
  if ((await getSettings()).sending_paused) throw new Error("All sending is paused in Settings.");
  // Atomic claim so a double click or two reviewers cannot send twice.
  const [draft] = await db().update("drafts", { id, status: ["pending", "failed"] }, { status: "sending", decided_by: by, error: null });
  if (!draft) throw new Error("This draft was already sent or rejected.");
  try {
    if (!draft.body.trim()) throw new Error("The reply is empty.");
    const lead = await db().get("leads", { id: draft.lead_id });
    if (!lead) throw new Error("Lead not found.");
    const blocked = await suppressionReason(lead);
    if (blocked) throw new Error(blocked);
    const inbound = draft.message_id ? await db().get("messages", { id: draft.message_id }) : null;
    let externalId: string | null = null;

    if (!isDemo) {
      if (draft.channel === "email") {
        if (!inbound?.external_id || !inbound.account_ref) throw new Error("Missing the original email to reply to.");
        const viaMailbox = async () => {
          if (!lead.email) throw new Error("This person has no email address.");
          return sendFromMailbox({ from: inbound.account_ref!, to: lead.email, subject: draft.subject, text: draft.body, html: emailHtml(draft.body) });
        };
        // Instantly answers only its own campaigns. Anyone who wrote in on their own is answered from the mailbox.
        const enrolled = await db().get("enrollments", { lead_id: lead.id, channel: "email" });
        if (!enrolled?.campaign_id) externalId = await viaMailbox();
        else {
          try {
            externalId = (await instantly.reply({
              reply_to_uuid: inbound.external_id,
              eaccount: inbound.account_ref,
              subject: draft.subject,
              body: { text: draft.body, html: emailHtml(draft.body) },
            })).id ?? null;
          } catch (e) {
            if (!/not part of an Instantly campaign/i.test((e as Error).message)) throw e;
            externalId = await viaMailbox();
          }
        }
      } else {
        const e = await db().get("enrollments", { lead_id: lead.id, channel: "linkedin" });
        const chat = inbound?.thread_ref ?? e?.chat_id;
        if (!chat) throw new Error("No LinkedIn chat found for this person.");
        const account = inbound?.account_ref ?? (e?.account_id ? (await db().get("accounts", { id: e.account_id }))?.external_id : null);
        if (!account) throw new Error("No LinkedIn account is linked to this chat.");
        externalId = (await unipile.sendInChat(account, chat, draft.body)).message_id ?? null;
      }
    }

    await db().update("drafts", { id }, { status: "sent", sent_at: now() });
    await recordSent({
      lead_id: lead.id, channel: draft.channel, direction: "outbound", subject: draft.subject, body: draft.body,
      external_id: externalId, thread_ref: inbound?.thread_ref ?? null, account_ref: inbound?.account_ref ?? null,
      author: "ai_approved", created_at: now(),
    });
    // "Not interested" gets one polite close, then no further outreach.
    if (draft.label === "not_interested" && lead.email) await suppress("email", lead.email, "not interested");
    await log(by, "reply.sent", "lead", lead.id, draft.channel);
  } catch (e) {
    await db().update("drafts", { id, status: "sending" }, { status: "failed", error: (e as Error).message.slice(0, 500) });
    throw e;
  }
}
