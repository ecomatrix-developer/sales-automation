import "server-only";
import { db } from "../db";
import { getSettings } from "../core";
import { integrationStatus, isDemo } from "../env";
import { instantly } from "../integrations/instantly";
import { scopeLeads } from "../queries";
import { bounceStats } from "./events";
import type { SessionUser } from "../auth";
import type { Campaign, Channel, Enrollment, Lead, Message, Stage } from "../types";

export interface ReportFilters {
  from: string; // yyyy-mm-dd
  to: string;
  country: string;
  campaign: string; // campaign code or ""
  owner: string; // profile id or ""
}

export interface Row { label: string; leads: number; contacted: number; replies: number; interested: number; meetings: number; per100: number }

const DAY = 86400_000;
const day = (iso: string) => iso.slice(0, 10);
const per100 = (meetings: number, contacted: number) => (contacted ? Math.round((meetings / contacted) * 1000) / 10 : 0);

/** A person has gone through the invitation once the card left "ready" and "started". */
const LI_INVITED = (e: Enrollment) => e.connection_status !== "none" || !["ready", "started"].includes(e.stage);
const LI_ACCEPTED = (e: Enrollment) => e.connection_status === "accepted" || ["accepted", "message_sent", "followup_sent"].includes(e.stage);
const POSITIVE: Stage[] = ["positive", "meeting"];

export const defaultFilters = (): ReportFilters => ({
  from: day(new Date(Date.now() - 30 * DAY).toISOString()),
  to: day(new Date().toISOString()),
  country: "",
  campaign: "",
  owner: "",
});

export async function buildReport(user: SessionUser, f: ReportFilters) {
  const settings = await getSettings();
  const [allLeads, enrollments, campaigns, profiles, prospects, activity] = await Promise.all([
    db().list("leads"),
    db().list("enrollments"),
    db().list("campaigns", {}, { orderBy: "code" }),
    db().list("profiles"),
    db().list("prospects"),
    db().list("activity", { action: ["email.sent", "limit.changed"] }, { orderBy: "created_at", desc: true, limit: 5000 }),
  ]);
  const campaignByCode = new Map(campaigns.map((c) => [c.code, c]));
  const wantedCampaign = f.campaign ? campaignByCode.get(f.campaign) : undefined;

  const fromMs = Date.parse(`${f.from}T00:00:00Z`);
  const toMs = Date.parse(`${f.to}T23:59:59Z`);
  const inRange = (iso: string) => {
    const t = Date.parse(iso);
    return t >= fromMs && t <= toMs;
  };

  // Leads this person may see, narrowed by the filters.
  const visible = scopeLeads(user, allLeads).filter((l) =>
    (!f.country || l.country.toLowerCase() === f.country.toLowerCase()) &&
    (!f.owner || l.owner_id === f.owner) &&
    (!f.campaign || l.best_campaign === f.campaign || enrollments.some((e) => e.lead_id === l.id && e.campaign_id === wantedCampaign?.id)));
  const ids = new Set(visible.map((l) => l.id));
  const leadById = new Map(visible.map((l) => [l.id, l]));
  const mine = enrollments.filter((e) => ids.has(e.lead_id));

  const messages: Message[] = ids.size ? await db().list("messages", {}, { orderBy: "created_at", desc: true, limit: 20000 }) : [];
  const msgs = messages.filter((m) => ids.has(m.lead_id));
  const msgsIn = msgs.filter((m) => inRange(m.created_at));
  const repliedLeads = (channel: Channel, list: Message[]) => new Set(list.filter((m) => m.channel === channel && m.direction === "inbound").map((m) => m.lead_id));

  const emailEnr = mine.filter((e) => e.channel === "email" && e.stage !== "ready" && inRange(e.created_at));
  const liEnr = mine.filter((e) => e.channel === "linkedin" && inRange(e.created_at));
  const emailReplied = repliedLeads("email", msgsIn);
  const liReplied = repliedLeads("linkedin", msgsIn);

  const email = {
    // Outreach only. Replies you approved and sent are counted separately.
    sent: msgsIn.filter((m) => m.channel === "email" && m.direction === "outbound" && m.author !== "ai_approved").length,
    repliesSent: msgsIn.filter((m) => m.channel === "email" && m.direction === "outbound" && m.author === "ai_approved").length,
    contacted: emailEnr.length,
    replies: emailReplied.size,
    interested: emailEnr.filter((e) => POSITIVE.includes(e.stage)).length,
    meetings: emailEnr.filter((e) => e.stage === "meeting").length,
    notInterested: emailEnr.filter((e) => e.stage === "negative").length,
  };
  const linkedin = {
    identified: visible.filter((l) => l.linkedin_url && inRange(l.created_at)).length,
    invited: liEnr.filter(LI_INVITED).length,
    accepted: liEnr.filter(LI_ACCEPTED).length,
    declined: liEnr.filter((e) => e.connection_status === "declined" || e.stage === "declined").length,
    replied: liReplied.size,
    qualified: liEnr.filter((e) => POSITIVE.includes(e.stage)).length,
    meetings: liEnr.filter((e) => e.stage === "meeting").length,
    notInterested: liEnr.filter((e) => e.stage === "negative").length,
  };

  /** One row of the "meetings per 100 contacted" tables. */
  const rowFor = (label: string, leadList: Lead[]): Row => {
    const set = new Set(leadList.map((l) => l.id));
    const en = mine.filter((e) => set.has(e.lead_id) && e.stage !== "ready" && inRange(e.created_at));
    const replied = new Set(msgsIn.filter((m) => m.direction === "inbound" && set.has(m.lead_id)).map((m) => m.lead_id));
    const meetings = en.filter((e) => e.stage === "meeting").length;
    return { label, leads: leadList.filter((l) => inRange(l.created_at)).length, contacted: new Set(en.map((e) => e.lead_id)).size, replies: replied.size, interested: en.filter((e) => POSITIVE.includes(e.stage)).length, meetings, per100: per100(meetings, new Set(en.map((e) => e.lead_id)).size) };
  };
  const group = (key: (l: Lead) => string) => {
    const map = new Map<string, Lead[]>();
    for (const l of visible) map.set(key(l) || "Unknown", [...(map.get(key(l) || "Unknown") ?? []), l]);
    return [...map.entries()].map(([k, v]) => rowFor(k, v)).sort((a, b) => b.contacted - a.contacted || b.leads - a.leads);
  };
  const byCampaign = group((l) => (l.best_campaign ? `${l.best_campaign} ${campaignByCode.get(l.best_campaign)?.name ?? ""}`.trim() : "No campaign"));
  const byCountry = group((l) => l.country);
  const nameOf = new Map(profiles.map((p) => [p.id, p.full_name || p.email]));
  const byOwner = group((l) => (l.owner_id ? nameOf.get(l.owner_id) ?? "Unknown person" : "Unassigned"));
  const byChannel: Row[] = [
    { label: "Email", leads: 0, contacted: email.contacted, replies: email.replies, interested: email.interested, meetings: email.meetings, per100: per100(email.meetings, email.contacted) },
    { label: "LinkedIn", leads: 0, contacted: linkedin.invited, replies: linkedin.replied, interested: linkedin.qualified, meetings: linkedin.meetings, per100: per100(linkedin.meetings, linkedin.invited) },
  ];

  // Client acquisition: the last six months, month by month.
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - (5 - i));
    return d.toISOString().slice(0, 7);
  });
  const trend = months.map((m) => {
    const en = mine.filter((e) => e.created_at.startsWith(m) && e.stage !== "ready");
    return { month: m, leads: visible.filter((l) => l.created_at.startsWith(m)).length, contacted: new Set(en.map((e) => e.lead_id)).size, meetings: en.filter((e) => e.stage === "meeting").length };
  });

  /* ------------------------------------------------------- Weekly report */
  const weekAgo = Date.now() - 7 * DAY;
  const week = (iso: string) => Date.parse(iso) >= weekAgo;
  const wk = {
    newCompanies: prospects.filter((p) => p.kind === "company" && week(p.created_at)).length,
    approved: visible.filter((l) => l.source === "generated" && week(l.created_at)).length,
    rejected: prospects.filter((p) => p.status === "dismissed" && week(p.created_at)).length,
    emailsSent: msgs.filter((m) => m.channel === "email" && m.direction === "outbound" && m.author !== "ai_approved" && week(m.created_at)).length,
    replies: new Set(msgs.filter((m) => m.direction === "inbound" && week(m.created_at)).map((m) => `${m.lead_id}`)).size,
    interested: mine.filter((e) => POSITIVE.includes(e.stage) && week(e.last_activity_at)).length,
    meetings: mine.filter((e) => e.stage === "meeting" && week(e.last_activity_at)).length,
    invites: mine.filter((e) => e.channel === "linkedin" && LI_INVITED(e) && week(e.created_at)).length,
    accepts: mine.filter((e) => e.channel === "linkedin" && LI_ACCEPTED(e) && week(e.last_activity_at)).length,
    liReplies: new Set(msgs.filter((m) => m.channel === "linkedin" && m.direction === "inbound" && week(m.created_at)).map((m) => m.lead_id)).size,
  };
  // Rejection reasons, most common first, so a rule that keeps firing is easy to spot.
  const reasons = new Map<string, number>();
  for (const p of prospects) if (p.status === "dismissed") reasons.set(p.dismiss_reason || "No reason given", (reasons.get(p.dismiss_reason || "No reason given") ?? 0) + 1);
  const rejectionReasons = [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 12);

  /* --------------------------------------------------------- Market size */
  const sendDays = settings.send_days.length || 5;
  const perMonth = Math.max(1, settings.email_daily_limit * sendDays * 4.3);
  const engaged = new Set(enrollments.filter((e) => e.stage !== "ready").map((e) => e.lead_id));
  const market = new Map<string, { campaign: string; country: string; reachable: number; used: number; prospects: number }>();
  for (const l of scopeLeads(user, allLeads)) {
    const k = `${l.best_campaign ?? "–"}|${l.country || "Unknown"}`;
    const row = market.get(k) ?? { campaign: l.best_campaign ?? "–", country: l.country || "Unknown", reachable: 0, used: 0, prospects: 0 };
    if (engaged.has(l.id)) row.used++;
    else row.reachable++;
    market.set(k, row);
  }
  for (const p of prospects) {
    if (p.kind !== "person" || p.status !== "new") continue;
    const k = `${p.service ?? "–"}|${p.country || "Unknown"}`;
    const row = market.get(k) ?? { campaign: p.service ?? "–", country: p.country || "Unknown", reachable: 0, used: 0, prospects: 0 };
    row.prospects++;
    market.set(k, row);
  }
  const marketSize = [...market.values()]
    .map((m) => ({ ...m, months: Math.round(((m.reachable + m.prospects) / perMonth) * 10) / 10 }))
    .sort((a, b) => b.reachable + b.prospects - (a.reachable + a.prospects));

  /* ------------------------------------------------------- Review points */
  const firstSend = activity.filter((a) => a.action === "email.sent").at(-1)?.created_at ?? msgs.filter((m) => m.direction === "outbound" && m.author !== "ai_approved").at(-1)?.created_at ?? null;
  const launchMs = firstSend ? Date.parse(firstSend) : null;
  const reviews = [45, 90, 120].map((d) => {
    const due = launchMs ? launchMs + d * DAY : null;
    const upTo = (iso: string) => !due || Date.parse(iso) <= Math.min(due, Date.now());
    const en = mine.filter((e) => e.stage !== "ready" && upTo(e.created_at));
    return {
      day: d,
      dueOn: due ? new Date(due).toISOString().slice(0, 10) : null,
      status: !due ? "Not started" : due <= Date.now() ? "Due now" : `In ${Math.ceil((due - Date.now()) / DAY)} days`,
      contacted: new Set(en.map((e) => e.lead_id)).size,
      replies: new Set(msgs.filter((m) => m.direction === "inbound" && upTo(m.created_at)).map((m) => m.lead_id)).size,
      meetings: en.filter((e) => e.stage === "meeting").length,
    };
  });

  /* --------------------------------------------------------------- Health */
  const bounce = await bounceStats();
  const limitChange = activity.find((a) => a.action === "limit.changed");

  // What Instantly itself says about each campaign: the sending source of truth.
  let fromInstantly: { code: string; name: string; leads: number; contacted: number; sent: number; replies: number; bounced: number; unsubscribed: number }[] = [];
  let instantlyError = "";
  if (!isDemo && integrationStatus().instantly) {
    const synced = campaigns.filter((c) => c.instantly_campaign_id && (!f.campaign || c.code === f.campaign));
    const stats = await Promise.all(synced.map((c) => instantly.campaignStats(c.instantly_campaign_id!).then((r) => ({ c, s: r[0] }), (e: Error) => { instantlyError = e.message; return null; })));
    fromInstantly = stats.flatMap((x) => (x?.s ? [{ code: x.c.code, name: x.c.name, leads: x.s.leads_count, contacted: x.s.contacted_count, sent: x.s.emails_sent_count, replies: x.s.reply_count, bounced: x.s.bounced_count, unsubscribed: x.s.unsubscribed_count }] : []));
  }

  const countries = [...new Set(scopeLeads(user, allLeads).map((l) => l.country).filter(Boolean))].sort();
  return {
    email, linkedin, byCampaign, byCountry, byOwner, byChannel, trend, weekly: wk, rejectionReasons, marketSize, reviews,
    health: { bounceRate: Math.round(bounce.rate * 10) / 10, sent7d: bounce.sent, limit: settings.email_daily_limit, paused: settings.sending_paused, limitChange: limitChange ? { by: limitChange.actor, at: limitChange.created_at, detail: limitChange.detail } : null },
    options: { countries, campaigns: campaigns.map((c: Campaign) => ({ code: c.code, name: c.name })), owners: profiles.map((p) => ({ id: p.id, name: p.full_name || p.email })) },
    fromInstantly, instantlyError,
    missingFields: { country: visible.filter((l) => !l.country).length, campaign: visible.filter((l) => !l.best_campaign).length },
    leadCount: visible.length,
    byLead: leadById.size,
  };
}
