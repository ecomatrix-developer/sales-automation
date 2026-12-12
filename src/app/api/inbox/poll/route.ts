import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { integrationStatus, isDemo } from "@/lib/env";
import { syncInbox } from "@/lib/services/events";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Instantly allows 20 mail reads a minute, so one check every 20 seconds across all open tabs is safe.
const EVERY = 20_000;
const state = globalThis as unknown as { __inboxAt?: number; __inboxBusy?: boolean };

/** Called by the open app: looks for new mail now, then says how many drafts are waiting. */
export async function GET() {
  if (!(await currentUser())) return new NextResponse("Unauthorized", { status: 401 });
  let fresh = 0;
  const due = Date.now() - (state.__inboxAt ?? 0) >= EVERY;
  if (!isDemo && integrationStatus().instantly && due && !state.__inboxBusy) {
    state.__inboxBusy = true;
    state.__inboxAt = Date.now();
    try {
      fresh = await syncInbox();
    } catch {
      /* the next check tries again */
    } finally {
      state.__inboxBusy = false;
    }
  }
  return NextResponse.json({ fresh, pending: await db().count("drafts", { status: ["pending", "failed"] }) });
}
