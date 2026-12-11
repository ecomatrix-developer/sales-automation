import "server-only";
import { db } from "../db";
import { integrationStatus, isDemo } from "../env";
import { getSettings, now } from "../core";
import { inWindow, nextOpening } from "../schedule";
import type { Channel } from "../types";

/** The scheduler leaves a mark each time it runs, so the screen can say whether it is alive. */
export async function recordHeartbeat() {
  const data = { at: now() } as never;
  const changed = await db().update("settings", { id: "heartbeat" }, { data });
  if (!changed.length) await db().insert("settings", [{ id: "heartbeat", data }]).catch(() => undefined);
}

export async function schedulerAlive() {
  if (isDemo) return true;
  const row = await db().get("settings", { id: "heartbeat" });
  const at = (row?.data as { at?: string } | undefined)?.at;
  return Boolean(at && Date.now() - Date.parse(at) < 4 * 60_000);
}

export interface Blocker {
  text: string;
  href?: string;
  link?: string;
}

/** Everything that would stop a started card on this channel from actually going out. */
export async function boardStatus(channel: Channel) {
  const s = await getSettings();
  const [accounts, campaigns, alive] = await Promise.all([db().list("accounts", { channel }), db().list("campaigns", {}, { orderBy: "code" }), schedulerAlive()]);
  const blockers: Blocker[] = [];
  if (s.sending_paused) blockers.push({ text: "Sending is switched off. Nothing goes out until it is on." });
  if (!alive) blockers.push({ text: "The background timer has not run in the last few minutes. Keep the app running; it starts about 15 seconds after the server does." });
  if (!s.send_days.length) blockers.push({ text: "No sending days are ticked in Schedule and limits." });

  if (channel === "linkedin") {
    if (!integrationStatus().unipile) blockers.push({ text: "Unipile is not configured.", href: "/accounts?channel=linkedin", link: "Accounts" });
    else if (!accounts.some((a) => a.enabled && a.status === "ok")) blockers.push({ text: "No LinkedIn account is connected and enabled.", href: "/accounts?channel=linkedin", link: "Connect LinkedIn" });
    if (!s.linkedin_sequence_approved) blockers.push({ text: "The LinkedIn messages are not approved.", href: "/linkedin-sequence", link: "Review and approve" });
    if (s.linkedin_mode === "manual") blockers.push({ text: "LinkedIn is in manual mode: the app lists tasks for you and sends nothing." });
  } else {
    if (!accounts.some((a) => a.status === "ok")) blockers.push({ text: "No sending mailbox is connected.", href: "/accounts?channel=email", link: "Add a mailbox" });
    if (!s.postal_address) blockers.push({ text: "Add your postal address. The law requires it in every cold email.", href: "/settings", link: "Open Settings" });
    const ready = campaigns.filter((c) => c.status !== "draft" && c.instantly_campaign_id);
    if (!ready.length) blockers.push({ text: "No campaign is approved and synced yet.", href: "/campaigns", link: "Open campaigns" });
    for (const c of campaigns.filter((c) => c.status === "paused")) blockers.push({ text: `Campaign ${c.code} is paused.`, href: `/campaigns/${c.code}`, link: "Resume it" });
  }

  return { sendingOn: !s.sending_paused, windowOpen: inWindow(s), nextOpening: nextOpening(s), schedulerAlive: alive, blockers, settings: s };
}

export interface SetupState {
  mailbox: boolean;
  linkedin: boolean;
  identity: boolean;
  campaign: boolean;
  sequence: boolean;
  lead: boolean;
  queued: boolean;
  sending: boolean;
  started: boolean;
  reply: boolean;
}

/** Which setup steps are already done, for the guide and the assistant. */
export async function setupState(): Promise<SetupState> {
  const s = await getSettings();
  const [accounts, campaigns, leads, enrollments, messages] = await Promise.all([
    db().list("accounts"),
    db().list("campaigns"),
    db().list("leads", {}, { limit: 1 }),
    db().list("enrollments"),
    db().list("messages", { direction: "inbound" }, { limit: 1 }),
  ]);
  return {
    mailbox: accounts.some((a) => a.channel === "email" && a.status === "ok"),
    linkedin: accounts.some((a) => a.channel === "linkedin" && a.status === "ok"),
    identity: Boolean(s.postal_address && s.signature),
    campaign: campaigns.some((c) => c.status !== "draft" && c.instantly_campaign_id),
    sequence: s.linkedin_sequence_approved,
    lead: leads.length > 0,
    queued: enrollments.length > 0,
    sending: !s.sending_paused,
    started: enrollments.some((e) => e.stage !== "ready"),
    reply: messages.length > 0,
  };
}
