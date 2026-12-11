import "server-only";
import { db, UniqueViolation } from "../db";
import { isDemo } from "../env";
import { getSettings, log, now, render, suppressionReason } from "../core";
import { mergeVars, serviceFor } from "../merge";
import { inWindow } from "../schedule";
import { unipile, UnipileError } from "../integrations/unipile";
import type { Account, Campaign, Enrollment, Lead, Message, Settings, Stage } from "../types";

/** Same account + date always gives the same cap, and never repeats yesterday's. */
export function dailyCap(accountId: string, date: string, min: number, max: number, previous: number | null) {
  let h = 0;
  for (const ch of accountId + date) h = (Math.imul(31, h) + ch.charCodeAt(0)) | 0;
  h ^= h << 13;
  h ^= h >>> 17;
  h ^= h << 5;
  const pool: number[] = [];
  for (let n = min; n <= max; n++) if (n !== previous) pool.push(n);
  return pool.length ? pool[(h >>> 0) % pool.length] : min;
}

export interface NextAction {
  type: "invite" | "message" | "wait" | "done";
  text: string;
  messageIndex: number;
}

/** step 0 = invite; step n = nth message after acceptance. */
export function nextAction(e: Enrollment, lead: Lead, campaigns: Campaign[], s: Settings): NextAction {
  const vars = mergeVars(lead, serviceFor(lead, campaigns), s);
  if (e.step === 0) return { type: "invite", text: s.linkedin_send_note ? render(s.linkedin_sequence.note, vars).slice(0, 300) : "", messageIndex: -1 };
  if (e.connection_status !== "accepted") return { type: "wait", text: "", messageIndex: -1 };
  const msg = s.linkedin_sequence.messages[e.step - 1];
  return msg ? { type: "message", text: render(msg.body, vars), messageIndex: e.step - 1 } : { type: "done", text: "", messageIndex: -1 };
}

/**
 * Saves a message that has already left. A sync or webhook may have stored it first, and that
 * must never count as a failed send, because a failed send is retried.
 */
export async function recordSent(row: Partial<Message>) {
  try {
    await db().insert("messages", [row]);
  } catch (e) {
    if (!(e instanceof UniqueViolation)) throw e;
    await db().update("messages", { external_id: row.external_id }, { author: row.author });
  }
}

/** A message sent from LinkedIn itself: keep the thread complete and retire any pending draft. */
export async function recordOwnMessage(leadId: string, m: { id: string; chatId: string; accountRef: string | null; text: string }) {
  if (await db().get("messages", { external_id: m.id })) return;
  const sent = await db().list("messages", { lead_id: leadId, channel: "linkedin", direction: "outbound" });
  if (sent.some((x) => x.body.trim() === m.text.trim())) return; // already recorded by the app
  try {
    await db().insert("messages", [{ lead_id: leadId, channel: "linkedin", direction: "outbound", subject: "", body: m.text, external_id: m.id, thread_ref: m.chatId, account_ref: m.accountRef, author: "human", created_at: now() }]);
    await db().update("drafts", { lead_id: leadId, channel: "linkedin", status: "pending" }, { status: "superseded" });
  } catch (e) {
    if (!(e instanceof UniqueViolation)) throw e;
  }
}

/** Records a completed invite or message and schedules what follows. */
export async function advance(e: Enrollment, lead: Lead, action: NextAction, extra: { chatId?: string; messageId?: string; accountRef?: string } = {}) {
  if (action.type === "invite") {
    await db().update("enrollments", { id: e.id, state: "active" }, { step: 1, stage: "request_sent", connection_status: "pending", next_action_at: null, retries: 0, last_error: null, last_activity_at: now() });
    return;
  }
  const { messages } = (await getSettings()).linkedin_sequence;
  const next = messages[action.messageIndex + 1];
  const gap = next ? Math.max(1, next.day - messages[action.messageIndex].day) : 0;
  await recordSent({
    lead_id: lead.id, channel: "linkedin", direction: "outbound", subject: "", body: action.text, external_id: extra.messageId ?? null,
    thread_ref: extra.chatId ?? e.chat_id, account_ref: extra.accountRef ?? null, author: "sequence", created_at: now(),
  });
  await db().update("enrollments", { id: e.id, state: "active" }, {
    step: e.step + 1, stage: action.messageIndex === 0 ? "message_sent" : "followup_sent", chat_id: extra.chatId ?? e.chat_id,
    next_action_at: next ? new Date(Date.now() + gap * 86400_000).toISOString() : null,
    state: next ? "active" : "completed", retries: 0, last_error: null, last_activity_at: now(),
  });
}

/**
 * Called by cron every few minutes. Each account does at most one action per run and
 * then rests 3-8 minutes, which keeps the pace human without long-running functions.
 */
export async function runLinkedin() {
  const s = await getSettings();
  if (s.sending_paused) return { skipped: "sending paused" };
  if (s.linkedin_mode !== "automated") return { skipped: "manual mode" };
  if (!s.linkedin_sequence_approved) return { skipped: "LinkedIn messages are not approved" };
  if (!inWindow(s)) return { skipped: "outside sending window" };

  const today = new Date().toISOString().slice(0, 10);
  const accounts = await db().list("accounts", { channel: "linkedin", enabled: true, status: "ok" });
  const due = (await db().list("enrollments", { channel: "linkedin", state: "active" }, { orderBy: "next_action_at" }))
    .filter((e) => e.next_action_at && e.next_action_at <= now() && e.stage !== "ready");
  const campaigns = await db().list("campaigns");
  const claimed = new Set<string>();
  let sent = 0;

  for (const account of accounts) {
    if (account.next_send_after && account.next_send_after > now()) continue;
    const fresh: Account = account.cap_date === today
      ? account
      : { ...account, cap_date: today, invites_today: 0, messages_today: 0, daily_cap: dailyCap(account.id, today, s.linkedin_cap_min, s.linkedin_cap_max, account.daily_cap) };
    if (account.cap_date !== today)
      await db().update("accounts", { id: account.id }, { cap_date: today, invites_today: 0, messages_today: 0, daily_cap: fresh.daily_cap });

    const e = due.find((x) => {
      if (claimed.has(x.id)) return false;
      if (x.account_id && x.account_id !== account.id) return false;
      return x.step === 0 ? fresh.invites_today < (fresh.daily_cap ?? 0) : fresh.messages_today < 80;
    });
    if (!e) continue;
    claimed.add(e.id);

    // Claim the row so an overlapping run cannot act on it too.
    const [mine] = await db().update("enrollments", { id: e.id, next_action_at: e.next_action_at }, { next_action_at: new Date(Date.now() + 15 * 60_000).toISOString(), account_id: account.id });
    if (!mine) continue;

    const lead = await db().get("leads", { id: e.lead_id });
    if (!lead) continue;
    if (await suppressionReason(lead)) {
      await db().update("enrollments", { id: e.id }, { state: "stopped", next_action_at: null, last_error: "on do-not-contact" });
      continue;
    }
    const action = nextAction(e, lead, campaigns, s);
    if (action.type === "done" || action.type === "wait") {
      await db().update("enrollments", { id: e.id }, { next_action_at: null, ...(action.type === "done" ? { state: "completed" as const } : {}) });
      continue;
    }

    try {
      let extra: { chatId?: string; messageId?: string; accountRef?: string } = { accountRef: account.external_id };
      if (!isDemo) {
        let providerId = lead.provider_id;
        // An invite needs a fresh look, because LinkedIn accepts invites to existing connections.
        const profile = !providerId || action.type === "invite"
          ? await unipile.getProfile(account.external_id, providerId ?? lead.public_identifier!)
          : null;
        if (profile && profile.id !== providerId) {
          providerId = profile.id;
          await db().update("leads", { id: lead.id }, { provider_id: providerId });
        }
        if (action.type === "invite") {
          if (profile?.specifics?.network_distance === "FIRST_DEGREE") {
            await markAccepted({ ...e, account_id: account.id });
            continue;
          }
          await invite(account.external_id, providerId!, action.text);
        } else if (e.chat_id) extra = { ...extra, messageId: (await unipile.sendInChat(account.external_id, e.chat_id, action.text)).message_id };
        else {
          const chat = await unipile.startChat(account.external_id, providerId!, action.text);
          extra = { ...extra, chatId: chat.chat_id, messageId: chat.message_id };
        }
      }
      await advance({ ...e, account_id: account.id }, lead, action, extra);
      await db().update("accounts", { id: account.id }, action.type === "invite" ? { invites_today: fresh.invites_today + 1 } : { messages_today: fresh.messages_today + 1 });
      await log("system", `linkedin.${action.type}`, "lead", lead.id, account.name);
      sent++;
    } catch (err) {
      await log("system", "linkedin.failed", "lead", lead.id, (err as Error).message);
      const type = err instanceof UnipileError ? err.type : "";
      if (["provider/usage_limit_reached", "provider/too_many_requests", "api/too_many_requests"].includes(type)) {
        // LinkedIn's limit, not this person's fault: rest the account for a day.
        const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString();
        await db().update("enrollments", { id: e.id }, { next_action_at: tomorrow, last_error: (err as Error).message.slice(0, 300) });
        await db().update("accounts", { id: account.id }, { next_send_after: tomorrow });
        continue;
      }
      if (action.type === "invite" && type === "provider/conflict") {
        await advance({ ...e, account_id: account.id }, lead, action); // already invited
        continue;
      }
      // "Unprocessable" means LinkedIn will not take this person for now, so retrying is pointless.
      const retries = type === "provider/unprocessable_entity" ? 3 : e.retries + 1;
      await db().update("enrollments", { id: e.id }, {
        retries, last_error: (err as Error).message.slice(0, 300),
        state: retries >= 3 ? "stopped" : "active",
        next_action_at: retries >= 3 ? null : new Date(Date.now() + 6 * 3600_000).toISOString(),
      });
    }
    const pause = (3 + Math.random() * 5) * 60_000;
    await db().update("accounts", { id: account.id }, { next_send_after: new Date(Date.now() + pause).toISOString() });
  }
  return { sent };
}

/** Free accounts get very few invites with a note; when those run out, invite without one. */
async function invite(accountId: string, userId: string, note: string) {
  try {
    await unipile.invite(accountId, userId, note || undefined);
  } catch (e) {
    if (!(note && e instanceof UnipileError && /custom message/i.test(e.detail))) throw e;
    await unipile.invite(accountId, userId);
  }
}

/** First message goes out a few hours later, not the instant they accept. */
export const firstMessageAt = () => new Date(Date.now() + (3 + Math.random() * 20) * 3600_000).toISOString();

/** Stages that only describe the request, so a newer answer may replace them. A reply stage is never overwritten. */
const AWAITING: Stage[] = ["started", "request_sent", "declined"];

export async function markAccepted(e: Enrollment) {
  if (e.connection_status === "accepted") return;
  const resume = e.stage !== "ready" && (e.state === "active" || e.stage === "declined");
  await db().update("enrollments", { id: e.id }, {
    connection_status: "accepted", step: Math.max(1, e.step), last_activity_at: now(),
    ...(AWAITING.includes(e.stage) ? { stage: "accepted" as const } : {}),
    ...(resume ? { state: "active" as const, next_action_at: firstMessageAt(), last_error: null } : { next_action_at: null }),
  });
  await log("system", "linkedin.accepted", "lead", e.lead_id);
}

/** Ends the LinkedIn sequence only. The email sequence carries on. */
export async function markDeclined(e: Enrollment) {
  if (e.connection_status !== "pending") return;
  await db().update("enrollments", { id: e.id }, {
    connection_status: "declined", state: "stopped", next_action_at: null, last_activity_at: now(),
    ...(AWAITING.includes(e.stage) ? { stage: "declined" as const } : {}),
  });
  await log("system", "linkedin.declined", "lead", e.lead_id);
}

export async function onConnectionAccepted(p: { providerId: string; publicIdentifier: string | null }) {
  const lead =
    (await db().get("leads", { provider_id: p.providerId })) ??
    (p.publicIdentifier ? await db().get("leads", { public_identifier: p.publicIdentifier.toLowerCase() }) : null);
  if (!lead) return;
  if (!lead.provider_id) await db().update("leads", { id: lead.id }, { provider_id: p.providerId });
  const e = await db().get("enrollments", { lead_id: lead.id, channel: "linkedin" });
  if (e) await markAccepted(e);
}

/**
 * LinkedIn sends no "declined" event. A request that has left the pending list,
 * from someone who is still not a connection, was declined. Runs once a day and
 * looks up at most 15 profiles per account, because lookups count against limits.
 */
export async function checkInvitations() {
  if (isDemo || (await getSettings()).linkedin_mode !== "automated") return { checked: 0 };
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  let checked = 0;
  for (const account of await db().list("accounts", { channel: "linkedin", enabled: true, status: "ok" })) {
    try {
      const waiting = (await db().list("enrollments", { channel: "linkedin", connection_status: "pending", account_id: account.id }))
        .filter((e) => e.last_activity_at < dayAgo);
      if (!waiting.length) continue;
      const pending = new Set<string>();
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await unipile.sentInvitations(account.external_id, cursor);
        for (const i of page.data ?? []) {
          if (i.user?.id) pending.add(i.user.id);
          if (i.user?.public_identifier) pending.add(i.user.public_identifier.toLowerCase());
        }
        cursor = page.next_cursor;
      } while (cursor && ++pages < 20);
      if (cursor) continue; // incomplete list: do not guess

      let lookups = 0;
      for (const e of waiting) {
        if (lookups >= 15) break;
        const lead = await db().get("leads", { id: e.lead_id });
        const id = lead?.provider_id ?? lead?.public_identifier;
        if (!lead || !id || pending.has(lead.provider_id ?? "") || pending.has(lead.public_identifier ?? "")) continue;
        lookups++;
        const { specifics } = await unipile.getProfile(account.external_id, id);
        const distance = specifics?.network_distance;
        if (distance === "FIRST_DEGREE") await markAccepted(e);
        // An unknown distance proves nothing, so only a clear "not connected" counts.
        else if (distance && specifics?.relation_request_status !== "PENDING") await markDeclined(e);
        checked++;
      }
    } catch (err) {
      await log("system", "linkedin.check_failed", "account", account.id, (err as Error).message);
    }
  }
  return { checked };
}
