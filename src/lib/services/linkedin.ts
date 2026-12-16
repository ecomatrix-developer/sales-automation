import "server-only";
import { db, UniqueViolation } from "../db";
import { isDemo } from "../env";
import { getSettings, log, now, render, suppressionReason } from "../core";
import { mergeVars, serviceFor } from "../merge";
import { todayIST } from "../time";
import { dueAfter, inWindow } from "../schedule";
import { unipile, UnipileError } from "../integrations/unipile";
import { alert } from "./events";
import type { Account, Campaign, Enrollment, Lead, Message, Settings, Stage } from "../types";

/** Optional slow start for a newly connected account: 3 a day in week one, 5 in week two. */
export function warmupCap(connectedAt: string) {
  const days = (Date.now() - Date.parse(connectedAt)) / 86400_000;
  return days < 7 ? 3 : days < 14 ? 5 : Infinity;
}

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

/** The choice made when the lead was started wins; otherwise the setting in Settings decides. */
export const sendsNote = (lead: Lead, s: Settings) => (lead.custom?.linkedin_note ? lead.custom.linkedin_note === "yes" : s.linkedin_send_note);

/** step 0 = invite; step n = nth message after acceptance. */
export function nextAction(e: Enrollment, lead: Lead, campaigns: Campaign[], s: Settings): NextAction {
  const vars = mergeVars(lead, serviceFor(lead, campaigns), s);
  if (e.step === 0) return { type: "invite", text: sendsNote(lead, s) ? render(s.linkedin_sequence.note, vars).slice(0, 300) : "", messageIndex: -1 };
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
    next_action_at: next ? dueAfter(await getSettings(), gap, new Date(), next.time).toISOString() : null,
    state: next ? "active" : "completed", retries: 0, last_error: null, last_activity_at: now(),
  });
}

/**
 * Called by cron every few minutes. Each account does at most one action per run and
 * then rests for the gap chosen in Settings, which keeps the pace human without long-running functions.
 * The only LinkedIn calls made here are for the one person being contacted.
 */
export async function runLinkedin() {
  const result = await sendDue();
  if (!isDemo) {
    const s = await getSettings();
    if (s.linkedin_mode === "automated" && !s.sending_paused)
      await checkPendingInvites(await db().list("accounts", { channel: "linkedin", enabled: true, status: "ok" })).catch(() => undefined);
  }
  return result;
}

async function sendDue() {
  const s = await getSettings();
  if (s.sending_paused) return { skipped: "sending paused" };
  if (s.linkedin_mode !== "automated") return { skipped: "manual mode" };
  if (!s.linkedin_sequence_approved) return { skipped: "LinkedIn messages are not approved" };
  if (!inWindow(s)) return { skipped: "outside sending window" };

  const today = todayIST();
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
      return x.step === 0
        ? fresh.invites_today < Math.min(fresh.daily_cap ?? 0, s.linkedin_warmup ? warmupCap(account.created_at) : Infinity)
        : fresh.messages_today < s.linkedin_messages_per_day;
    });
    if (!e) continue;
    claimed.add(e.id);

    // Claim the row so an overlapping run cannot act on it too.
    const [mine] = await db().update("enrollments", { id: e.id, next_action_at: e.next_action_at }, { next_action_at: new Date(Date.now() + 15 * 60_000).toISOString(), account_id: account.id });
    if (!mine) continue;
    // Rest the account whatever happens next.
    const gap = (s.linkedin_gap_min + Math.random() * (s.linkedin_gap_max - s.linkedin_gap_min)) * 60_000;
    await db().update("accounts", { id: account.id }, { next_send_after: new Date(Date.now() + gap).toISOString() });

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
        // One profile lookup per person, ever: only to learn the id LinkedIn needs for sending.
        if (!providerId) {
          const profile = await unipile.getProfile(account.external_id, lead.public_identifier!);
          providerId = profile.id;
          await db().update("leads", { id: lead.id }, { provider_id: providerId });
          if (action.type === "invite" && profile.specifics?.network_distance === "FIRST_DEGREE") {
            await markAccepted({ ...e, account_id: account.id });
            continue;
          }
        }
        if (action.type === "invite") {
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
      const status = err instanceof UnipileError ? err.status : 0;
      const message = (err as Error).message.slice(0, 300);
      // The person goes back in the queue untouched: the problem is the account, not them.
      const requeue = (at: string | null) => db().update("enrollments", { id: e.id }, { next_action_at: at, account_id: e.account_id, last_error: message });
      const rest = async (days: number) => {
        const until = new Date(Date.now() + days * 86400_000).toISOString();
        await requeue(until);
        await db().update("accounts", { id: account.id }, { next_send_after: until });
      };
      // Our own provider's speed limit: LinkedIn never saw the request.
      if (type === "api/too_many_requests") {
        await rest(1);
        continue;
      }
      // Signed out, blocked, limited or throttled. Whether to stop is the user's setting.
      if (type === "provider/usage_limit_reached" || status === 401 || status === 403 || status === 429 || /restrict|checkpoint/i.test(message)) {
        // A signed-out account cannot recover by waiting, so it is marked disconnected whatever the setting says.
        if (!s.linkedin_auto_stop && status !== 401) {
          await rest(1);
          await alert("LinkedIn refused an action", `${account.name}: ${message}. It will try again tomorrow. To stop it, untick "Use for sending" on the Accounts page.`);
          continue;
        }
        await requeue(e.next_action_at);
        await db().update("accounts", { id: account.id }, status === 401 ? { status: "disconnected" } : { enabled: false });
        await alert("LinkedIn sending stopped for safety", `${account.name}: ${message}. Nothing more will be sent from it until you ${status === 401 ? "press Reconnect" : 'tick "Use for sending" again'} on the Accounts page. Check the account on linkedin.com first.`);
        continue;
      }
      if (action.type === "invite" && type === "provider/conflict") {
        await advance({ ...e, account_id: account.id }, lead, action); // already invited
        continue;
      }
      // "Unprocessable" means LinkedIn will not take this person for now, so retrying is pointless.
      const retries = type === "provider/unprocessable_entity" ? 3 : e.retries + 1;
      await db().update("enrollments", { id: e.id }, {
        retries, last_error: message,
        state: retries >= 3 ? "stopped" : "active",
        next_action_at: retries >= 3 ? null : new Date(Date.now() + 6 * 3600_000).toISOString(),
      });
    }
  }
  return { sent };
}

/**
 * Webhooks cannot reach an app running on your own computer, so an accepted invitation would never be noticed.
 * LinkedIn restricts accounts that read many profiles, so each waiting person is looked at twice a day at most, one per run.
 */
async function checkPendingInvites(accounts: Account[]) {
  const twelveHours = new Date(Date.now() - 12 * 3600_000).toISOString();
  const waiting = (await db().list("enrollments", { channel: "linkedin", state: "active", connection_status: "pending" })).slice(0, 50);
  let looked = 0;
  for (const e of waiting) {
    if (looked >= 1) break;
    const account = accounts.find((a) => a.id === e.account_id) ?? accounts[0];
    const lead = await db().get("leads", { id: e.lead_id });
    if (!account || !lead?.public_identifier || e.last_activity_at > new Date(Date.now() - 5 * 60_000).toISOString()) continue;
    if ((lead.custom?.li_checked_at ?? "") > twelveHours) continue;
    looked++;
    try {
      await db().update("leads", { id: lead.id }, { custom: { ...lead.custom, li_checked_at: now() } });
      const profile = await unipile.getProfile(account.external_id, lead.public_identifier);
      if (profile.specifics?.network_distance === "FIRST_DEGREE") await markAccepted({ ...e, account_id: account.id });
    } catch (err) {
      await log("system", "linkedin.check_failed", "lead", lead.id, (err as Error).message);
      if (err instanceof UnipileError && err.status === 401) {
        await db().update("accounts", { id: account.id }, { status: "disconnected" });
        await alert("LinkedIn account needs attention", `${account.name} is signed out. Press Reconnect on the Accounts page.`);
      }
      break;
    }
  }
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

/**
 * First message: the number of hours set in Settings after they accept, or, if that message has its own
 * clock time, the first such time after those hours.
 */
export const firstMessageAt = (s: Settings) => {
  const first = s.linkedin_sequence.messages[0];
  const earliest = new Date(Date.now() + s.linkedin_first_message_hours * 3600_000 + (first?.day ?? 0) * 86400_000);
  if (!first?.time) return earliest.toISOString();
  const sameDay = dueAfter(s, 0, earliest, first.time);
  return (sameDay >= earliest ? sameDay : dueAfter(s, 1, earliest, first.time)).toISOString();
};

/** Stages that only describe the request, so a newer answer may replace them. A reply stage is never overwritten. */
const AWAITING: Stage[] = ["started", "request_sent", "declined"];

export async function markAccepted(e: Enrollment) {
  if (e.connection_status === "accepted") return;
  const resume = e.stage !== "ready" && (e.state === "active" || e.stage === "declined");
  await db().update("enrollments", { id: e.id }, {
    connection_status: "accepted", step: Math.max(1, e.step), last_activity_at: now(),
    ...(AWAITING.includes(e.stage) ? { stage: "accepted" as const } : {}),
    ...(resume ? { state: "active" as const, next_action_at: firstMessageAt(await getSettings()), last_error: null } : { next_action_at: null }),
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
