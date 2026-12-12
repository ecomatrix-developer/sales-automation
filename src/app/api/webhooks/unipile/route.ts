import { createHmac } from "node:crypto";
import { after, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSettings, log } from "@/lib/core";
import { unipile, type UnipileAccount, type UnipileMessage, type UnipileUser } from "@/lib/integrations/unipile";
import { alert, recordEvent, secretMatches } from "@/lib/services/events";
import { linkedinStatus, saveAccount } from "@/lib/services/accounts";
import { ingestInbound } from "@/lib/services/replies";
import { onConnectionAccepted, recordOwnMessage } from "@/lib/services/linkedin";

export const maxDuration = 120;

interface UnipileEvent {
  id: string;
  type: string;
  account_id: string;
  payload?: Partial<UnipileMessage> & { user?: UnipileUser; account?: UnipileAccount };
}

async function handle(ev: UnipileEvent) {
  if (ev.type === "account.add" || ev.type === "account.reconnect") {
    const a = ev.payload?.account;
    if (a?.provider === "linkedin") await saveAccount("linkedin", a.id, a.name ?? "", linkedinStatus(a));
    return;
  }
  if (ev.type.startsWith("account.status.")) {
    const state = ev.type.slice("account.status.".length);
    const ok = state === "running" || state === "degraded";
    const changed = await db().update("accounts", { channel: "linkedin", external_id: ev.account_id }, { status: ok ? "ok" : state });
    if (!ok && changed.length) await alert("LinkedIn account needs attention", `Unipile reports it is ${state}. Reconnect it on the Accounts page.`);
    return;
  }
  if (!(await db().get("accounts", { channel: "linkedin", external_id: ev.account_id }))) return;

  if (ev.type === "relation.new" && ev.payload?.user?.id) {
    await onConnectionAccepted({ providerId: ev.payload.user.id, publicIdentifier: ev.payload.user.public_identifier ?? null });
    return;
  }
  const m = ev.payload;
  if (ev.type !== "message.new" || !m?.id || !m.chat_id || !m.sender_id || !m.text || m.is_event || m.is_deleted) return;
  const known = await db().get("enrollments", { channel: "linkedin", chat_id: m.chat_id });
  const publicIdentifier = m.sender?.public_identifier?.toLowerCase() ?? null;
  const lead = known
    ? await db().get("leads", { id: known.lead_id })
    : m.is_sender ? null
    : ((await db().get("leads", { provider_id: m.sender_id })) ?? (publicIdentifier ? await db().get("leads", { public_identifier: publicIdentifier }) : null));

  if (lead && (await db().get("enrollments", { lead_id: lead.id, channel: "linkedin" }))) {
    if (m.is_sender) {
      await recordOwnMessage(lead.id, { id: m.id, chatId: m.chat_id, accountRef: ev.account_id, text: m.text });
      return;
    }
  } else {
    // Someone we never contacted wrote to us. They get a drafted answer only if the owner turned that on,
    // and only for a one-to-one chat. Our own messages to others are never read.
    if (m.is_sender || !(await getSettings()).draft_for_inbound) return;
  }
  // A chat we have not seen yet could be a group, which is not a message to us.
  if (!known && !(await unipile.getChat(ev.account_id, m.chat_id)).is_1to1) return;

  await ingestInbound({
    channel: "linkedin",
    externalId: m.id,
    text: m.text,
    providerId: m.sender_id,
    publicIdentifier,
    senderName: m.sender?.display_name,
    threadRef: m.chat_id,
    accountRef: ev.account_id,
  });
}

/** Unipile signs "timestamp.body" with the endpoint's own secret. */
function signed(header: string | null, raw: string, secret: string) {
  const parts = Object.fromEntries((header ?? "").split(",").map((x) => x.trim().split("=")));
  if (!parts.t || !parts.v0 || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  return secretMatches(parts.v0, createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex"));
}

export async function POST(request: Request) {
  const raw = await request.text();
  const stored = await db().get("settings", { id: "unipile_webhook" });
  const secret = String((stored?.data as { secret?: string } | undefined)?.secret ?? "");
  if (!signed(request.headers.get("unipile-signature"), raw, secret)) return new NextResponse("Unauthorized", { status: 401 });
  let event: UnipileEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad request", { status: 400 });
  }
  const key = `unipile:${event.id}`;
  if (await recordEvent("unipile", key, event)) {
    after(async () => {
      try {
        await handle(event);
        await db().update("webhook_events", { event_key: key }, { error: null });
      } catch (e) {
        await db().update("webhook_events", { event_key: key }, { error: (e as Error).message.slice(0, 500) });
        await log("system", "webhook.failed", "provider", "unipile", (e as Error).message);
      }
    });
  }
  return NextResponse.json({ ok: true });
}
