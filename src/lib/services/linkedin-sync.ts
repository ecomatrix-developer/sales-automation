import "server-only";
import { db } from "../db";
import { isDemo } from "../env";
import { log } from "../core";
import { unipile, type Page } from "../integrations/unipile";
import { ingestInbound } from "./replies";
import { onConnectionAccepted, recordOwnMessage } from "./linkedin";
import type { Account, Lead } from "../types";

/**
 * Accepted connections and new messages, read straight from Unipile. Webhooks do the same
 * thing faster, but they cannot reach a local machine and can be missed.
 * Only people already in the app are touched: other chats on the account are ignored.
 */
export async function syncLinkedin() {
  if (isDemo) return { accepted: 0, messages: 0 };
  const total = { accepted: 0, messages: 0 };
  for (const account of await db().list("accounts", { channel: "linkedin", enabled: true, status: "ok" })) {
    try {
      total.accepted += await syncAccepted(account);
      total.messages += await syncMessages(account);
    } catch (e) {
      await log("system", "linkedin.sync_failed", "account", account.id, (e as Error).message);
    }
  }
  return total;
}

async function pages<T>(max: number, load: (cursor?: string) => Promise<Page<T>>) {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < max; i++) {
    const res = await load(cursor);
    out.push(...(res.data ?? []));
    cursor = res.next_cursor;
    if (!cursor) break;
  }
  return out;
}

async function syncAccepted(account: Account) {
  const waiting = await db().list("enrollments", { channel: "linkedin", connection_status: "pending", account_id: account.id });
  if (!waiting.length) return 0;
  const leads = await db().list("leads", { id: waiting.map((e) => e.lead_id) });
  const ids = new Set(leads.flatMap((l) => [l.provider_id, l.public_identifier?.toLowerCase()]).filter(Boolean));

  let found = 0;
  for (const { user } of await pages(5, (c) => unipile.relations(account.external_id, c))) {
    const publicIdentifier = user.public_identifier?.toLowerCase() ?? null;
    if (!ids.has(user.id) && !(publicIdentifier && ids.has(publicIdentifier))) continue;
    await onConnectionAccepted({ providerId: user.id, publicIdentifier });
    found++;
  }
  return found;
}

/** Which of our leads, if any, a one-to-one chat belongs to. */
async function leadForChat(chatId: string, userId: string | undefined): Promise<Lead | null> {
  const e = await db().get("enrollments", { channel: "linkedin", chat_id: chatId });
  if (e) return db().get("leads", { id: e.lead_id });
  return userId ? db().get("leads", { provider_id: userId }) : null;
}

async function syncMessages(account: Account) {
  const since = new Date(Date.now() - 3 * 86400_000).toISOString();
  let found = 0;
  for (const chat of await pages(3, (c) => unipile.chats(account.external_id, c))) {
    if (!chat.is_1to1 || (chat.last_message_timestamp ?? "") < since) continue;
    const lead = await leadForChat(chat.id, chat.user_id);
    if (!lead) continue;
    const messages = ((await unipile.chatMessages(account.external_id, chat.id)).data ?? [])
      .filter((m) => m.timestamp >= since && m.text?.trim() && !m.is_event && !m.is_deleted)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    for (const m of messages) {
      if (await db().get("messages", { external_id: m.id })) continue;
      if (m.is_sender) {
        await recordOwnMessage(lead.id, { id: m.id, chatId: chat.id, accountRef: account.external_id, text: m.text! });
        continue;
      }
      await ingestInbound({
        channel: "linkedin", externalId: m.id, text: m.text!, providerId: lead.provider_id ?? m.sender_id,
        publicIdentifier: lead.public_identifier, threadRef: chat.id, accountRef: account.external_id,
      });
      found++;
    }
  }
  return found;
}
