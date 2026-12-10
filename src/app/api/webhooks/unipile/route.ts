import { createHash } from "node:crypto";
import { after, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { db, UniqueViolation } from "@/lib/db";
import { linkedinIdentifier, log, now } from "@/lib/core";
import { recordEvent, secretMatches, alert } from "@/lib/services/events";
import { ingestInbound } from "@/lib/services/replies";
import { onConnectionAccepted } from "@/lib/services/linkedin";

export const maxDuration = 120;

interface Attendee { attendee_provider_id?: string; attendee_name?: string; attendee_profile_url?: string }
interface UnipileEvent {
  event?: string;
  account_id?: string;
  account_type?: string;
  account_info?: { user_id?: string };
  chat_id?: string;
  message_id?: string;
  message?: string;
  sender?: Attendee;
  attendees?: Attendee[];
  user_provider_id?: string;
  user_public_identifier?: string;
  AccountStatus?: { account_id: string; message: string };
}

async function handle(ev: UnipileEvent) {
  if (ev.AccountStatus) {
    const ok = ["OK", "CREATION_SUCCESS", "RECONNECTED", "SYNC_SUCCESS", "CONNECTING"].includes(ev.AccountStatus.message);
    await db().update("accounts", { channel: "linkedin", external_id: ev.AccountStatus.account_id }, { status: ok ? "ok" : ev.AccountStatus.message.toLowerCase() });
    if (!ok) await alert("LinkedIn account needs attention", `Unipile reports "${ev.AccountStatus.message}". Reconnect it on the Accounts page.`);
    return;
  }
  if (ev.event === "new_relation" && ev.user_provider_id) {
    await onConnectionAccepted({ providerId: ev.user_provider_id, publicIdentifier: ev.user_public_identifier ?? null });
    return;
  }
  if (ev.event !== "message_received" || ev.account_type !== "LINKEDIN" || !ev.message_id || !ev.chat_id) return;
  if ((ev.attendees?.length ?? 0) > 2) return; // group chats are not leads

  const mine = ev.sender?.attendee_provider_id === ev.account_info?.user_id;
  if (mine) {
    // Sent from LinkedIn directly: keep the thread complete and retire any pending draft.
    const other = ev.attendees?.find((a) => a.attendee_provider_id !== ev.account_info?.user_id);
    const lead = other?.attendee_provider_id ? await db().get("leads", { provider_id: other.attendee_provider_id }) : null;
    if (!lead || !ev.message) return;
    try {
      await db().insert("messages", [{ lead_id: lead.id, channel: "linkedin", direction: "outbound", subject: "", body: ev.message, external_id: ev.message_id, thread_ref: ev.chat_id, account_ref: ev.account_id ?? null, author: "human", created_at: now() }]);
      await db().update("drafts", { lead_id: lead.id, channel: "linkedin", status: "pending" }, { status: "superseded" });
    } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
    }
    return;
  }
  await ingestInbound({
    channel: "linkedin",
    externalId: ev.message_id,
    text: ev.message ?? "",
    providerId: ev.sender?.attendee_provider_id,
    publicIdentifier: linkedinIdentifier(ev.sender?.attendee_profile_url),
    senderName: ev.sender?.attendee_name,
    threadRef: ev.chat_id,
    accountRef: ev.account_id,
  });
}

export async function POST(request: Request) {
  if (!secretMatches(request.headers.get("x-webhook-secret"), env.webhookSecret)) return new NextResponse("Unauthorized", { status: 401 });
  const raw = await request.text();
  let event: UnipileEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad request", { status: 400 });
  }
  const key = `unipile:${event.message_id ?? createHash("sha256").update(raw).digest("hex")}`;
  if (await recordEvent("unipile", key, event)) {
    after(async () => {
      try {
        await handle(event);
      } catch (e) {
        await db().update("webhook_events", { event_key: key }, { error: (e as Error).message.slice(0, 500) });
        await log("system", "webhook.failed", "provider", "unipile", (e as Error).message);
      }
    });
  }
  return NextResponse.json({ ok: true });
}
