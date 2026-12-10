import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { db } from "@/lib/db";
import { log, now } from "@/lib/core";
import { secretMatches } from "@/lib/services/events";

/** notify_url of the Unipile hosted-auth flow. It cannot send headers, so the secret is in the query. */
export async function POST(request: Request) {
  if (!secretMatches(new URL(request.url).searchParams.get("secret"), env.webhookSecret)) return new NextResponse("Unauthorized", { status: 401 });
  const body = (await request.json().catch(() => null)) as { status?: string; account_id?: string; name?: string } | null;
  if (!body?.account_id) return new NextResponse("Bad request", { status: 400 });
  const found = await db().get("accounts", { channel: "linkedin", external_id: body.account_id });
  if (found) await db().update("accounts", { id: found.id }, { status: "ok" });
  else
    await db().insert("accounts", [{ channel: "linkedin", external_id: body.account_id, name: body.name || "LinkedIn account", status: "ok", enabled: true, daily_cap: null, cap_date: null, invites_today: 0, messages_today: 0, next_send_after: null, created_at: now() }]);
  await log("system", "account.connected", "account", body.account_id, body.status ?? "");
  return NextResponse.json({ ok: true });
}
