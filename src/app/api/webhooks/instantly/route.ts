import { createHash } from "node:crypto";
import { after, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { db } from "@/lib/db";
import { handleInstantlyEvent, recordEvent, secretMatches, type InstantlyEvent } from "@/lib/services/events";

export const maxDuration = 120;

export async function POST(request: Request) {
  if (!secretMatches(request.headers.get("x-webhook-secret"), env.webhookSecret)) return new NextResponse("Unauthorized", { status: 401 });
  const raw = await request.text();
  let event: InstantlyEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad request", { status: 400 });
  }
  const key = `instantly:${createHash("sha256").update(raw).digest("hex")}`;
  if (await recordEvent("instantly", key, event)) {
    after(async () => {
      try {
        await handleInstantlyEvent(event);
        await db().update("webhook_events", { event_key: key }, { error: null });
      } catch (e) {
        await db().update("webhook_events", { event_key: key }, { error: (e as Error).message.slice(0, 500) });
      }
    });
  }
  return NextResponse.json({ ok: true });
}
