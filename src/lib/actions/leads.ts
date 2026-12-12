"use server";

import { run } from "./run";
import { can, requirePermission, requireUser } from "../auth";
import { db } from "../db";
import { getSettings, log, normDomain, now } from "../core";
import { visibleLeads } from "../queries";
import { upsertLeads, type LeadInput } from "../services/leads";
import { enroll, markDoNotContact, moveStage, removeFromInstantly, startAutomation, type Outcome } from "../services/automation";
import { syncSentEmails } from "../services/events";
import { sequencesFor } from "../services/sequences";
import { advance, nextAction, markAccepted, markDeclined } from "../services/linkedin";
import { researchCompany } from "../integrations/ai";
import { isDemo, env } from "../env";
import type { Channel, Lead, Stage } from "../types";

const describe = (o: Outcome, verb: string) => {
  const reasons = [...new Set(o.skipped.map((s) => s.reason))].slice(0, 3).join("; ");
  return `${o.done} lead(s) ${verb}.${o.skipped.length ? ` ${o.skipped.length} skipped: ${reasons}.` : ""}`;
};

/** Throws unless every id is visible to the caller. */
async function assertVisible(user: Awaited<ReturnType<typeof requireUser>>, ids: string[]) {
  const mine = new Set((await visibleLeads(user)).map((l) => l.id));
  if (ids.some((id) => !mine.has(id))) throw new Error("You do not have access to some of these leads.");
}

export async function importLeads(rows: LeadInput[]) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    if (rows.length > 5000) throw new Error("Import at most 5,000 rows at a time.");
    const out = await upsertLeads(rows, "upload");
    await log(user.name, "leads.imported", "leads", null, `${out.created.length} new, ${out.merged} merged, ${out.skipped} skipped`);
    return `${out.created.length} added, ${out.merged} already known, ${out.skipped} skipped (no email, LinkedIn or name + company).`;
  });
}

export async function addLead(input: LeadInput) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    const out = await upsertLeads([input], "manual");
    if (out.skipped) throw new Error("Add an email, a LinkedIn profile URL, or a name and company.");
    if (user.base === "manager" && out.created[0]) await db().update("leads", { id: out.created[0].id }, { owner_id: user.id });
    return out.created.length ? "Lead added." : "That person already exists; empty fields were filled in.";
  });
}

const EDITABLE = ["first_name", "last_name", "title", "company", "website", "city", "country", "sector", "building_code", "hook", "notes", "phone"] as const;

export async function updateLead(id: string, patch: Partial<Record<(typeof EDITABLE)[number], string>>) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    await assertVisible(user, [id]);
    const clean: Partial<Lead> = { updated_at: now() };
    for (const key of EDITABLE) if (typeof patch[key] === "string") clean[key] = patch[key]!.slice(0, 2000);
    if (clean.website) clean.company_domain = normDomain(clean.website);
    await db().update("leads", { id }, clean);
    await log(user.name, "lead.updated", "lead", id);
    return "Saved.";
  });
}

export async function deleteLeads(ids: string[]) {
  return run(async () => {
    const user = await requirePermission("leads.delete");
    await removeFromInstantly(await db().list("enrollments", { lead_id: ids }));
    for (const t of ["drafts", "messages", "enrollments"] as const) await db().remove(t, { lead_id: ids });
    await db().remove("leads", { id: ids });
    await log(user.name, "leads.deleted", "leads", null, `${ids.length}`);
    return `${ids.length} lead(s) deleted.`;
  });
}

export async function researchLeads(ids: string[]) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    await assertVisible(user, ids);
    if (ids.length > 3) throw new Error("Research up to 3 leads at a time (each one reads the company website).");
    const s = await getSettings();
    let done = 0;
    const problems: string[] = [];
    for (const lead of await db().list("leads", { id: ids })) {
      const domain = lead.company_domain;
      if (!domain) {
        problems.push(`${lead.first_name}: no company website`);
        continue;
      }
      try {
        const r = isDemo && !env.anthropicKey
          ? { score: 60 + (lead.company.length % 35), best_campaign: lead.best_campaign ?? "A", reason: "Demo score.", hook: `I noticed ${lead.company}'s recent project work.`, sector: lead.sector, building_code: lead.building_code }
          : await researchCompany({ model: s.ai_model, company: lead.company, domain, rules: s.icp.rules });
        await db().update("leads", { id: lead.id }, {
          score: r.score, score_reason: r.reason, best_campaign: r.best_campaign, hook: r.hook || lead.hook,
          sector: r.sector || lead.sector, building_code: r.building_code || lead.building_code, updated_at: now(),
        });
        done++;
      } catch (e) {
        problems.push(`${lead.first_name}: ${(e as Error).message}`);
      }
    }
    await log(user.name, "leads.researched", "leads", null, `${done}`);
    return `${done} researched.${problems.length ? ` ${problems.join("; ")}` : ""}`;
  });
}

export async function sendToAutomation(ids: string[], channel: Channel, campaignId: string | null) {
  return run(async () => {
    const user = await requirePermission("automation.run");
    return describe(await enroll(ids, channel, campaignId, user.name), "added to Ready for automation");
  });
}

export async function startCards(enrollmentIds: string[], withNote?: boolean) {
  return run(async () => {
    const user = await requirePermission("automation.run");
    // LinkedIn: remember, per person, whether their invitation carries the note.
    if (withNote !== undefined) {
      for (const e of await db().list("enrollments", { id: enrollmentIds, channel: "linkedin" })) {
        const lead = await db().get("leads", { id: e.lead_id });
        if (lead) await db().update("leads", { id: lead.id }, { custom: { ...lead.custom, linkedin_note: withNote ? "yes" : "no" } });
      }
    }
    const out = await startAutomation(enrollmentIds, user.name);
    if (!out.done && out.skipped.length) throw new Error(describe(out, "started"));
    return describe(out, "started");
  });
}

export async function previewStart(enrollmentIds: string[]) {
  return run<Outcome>(async () => {
    await requirePermission("automation.run");
    return { message: "", data: await startAutomation(enrollmentIds, "preview", true) };
  });
}

export async function moveCard(enrollmentId: string, stage: Stage) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    const e = await db().get("enrollments", { id: enrollmentId });
    if (!e) throw new Error("Card not found.");
    await assertVisible(user, [e.lead_id]);
    await moveStage(enrollmentId, stage, user.name);
    return "Card moved.";
  });
}

/** Takes cards off the board and out of Instantly. The people stay in All leads. */
export async function removeFromBoard(enrollmentIds: string[]) {
  return run(async () => {
    const user = await requirePermission("automation.run");
    const cards = await db().list("enrollments", { id: enrollmentIds });
    if (!cards.length) throw new Error("Those cards are no longer on the board.");
    await assertVisible(user, cards.map((e) => e.lead_id));
    await removeFromInstantly(cards);
    await db().remove("enrollments", { id: cards.map((e) => e.id) });
    await log(user.name, "automation.removed", "leads", null, `${cards.length}`);
    return `${cards.length} removed from the board${cards.some((e) => e.channel === "email" && e.external_id) ? " and from Instantly" : ""}.`;
  });
}

export async function doNotContact(leadId: string, reason: string) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    await assertVisible(user, [leadId]);
    const lead = await db().get("leads", { id: leadId });
    if (!lead) throw new Error("Lead not found.");
    await markDoNotContact(lead, reason || "manual", user.name);
    return "Added to do-not-contact. All sequences stopped.";
  });
}

export async function getLeadDetail(leadId: string) {
  const user = await requireUser();
  const lead = (await visibleLeads(user)).find((l) => l.id === leadId);
  if (!lead) return null;
  const masked = user.base === "developer";
  const enrollments = await db().list("enrollments", { lead_id: leadId });
  // Instantly does the sending, so ask it what has gone to this person.
  if (!isDemo && !masked && lead.email && enrollments.some((e) => e.channel === "email" && e.external_id))
    await syncSentEmails(lead.email).catch((e: Error) => console.error("sent mail:", e.message));
  return {
    lead,
    enrollments,
    sequences: masked ? [] : await sequencesFor(lead, enrollments),
    canDelete: can(user, "leads.delete"),
    messages: masked ? [] : await db().list("messages", { lead_id: leadId }, { orderBy: "created_at" }),
    drafts: masked ? [] : (await db().list("drafts", { lead_id: leadId, status: ["pending", "failed"] })).map((d) => ({ ...d, token_hash: null })),
    campaigns: (await db().list("campaigns", {}, { orderBy: "code" })).map((c) => ({ id: c.id, code: c.code, name: c.name })),
    activity: await db().list("activity", { entity: "lead", entity_id: leadId }, { orderBy: "created_at", desc: true, limit: 30 }),
    canSend: can(user, "replies.send") || (user.base === "manager" && (await getSettings()).managers_can_approve),
    canEdit: can(user, "leads.edit"),
  };
}

/* ----------------------------------------------------- Manual LinkedIn mode */

export async function completeTask(enrollmentId: string, outcome: "done" | "skip" | "accepted" | "declined") {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    const e = await db().get("enrollments", { id: enrollmentId });
    if (!e || e.channel !== "linkedin") throw new Error("Task not found.");
    await assertVisible(user, [e.lead_id]);
    const lead = (await db().get("leads", { id: e.lead_id }))!;
    if (outcome === "skip") {
      await db().update("enrollments", { id: e.id }, { next_action_at: new Date(Date.now() + 86400_000).toISOString() });
      return "Skipped until tomorrow.";
    }
    if (outcome === "accepted") {
      await markAccepted(e);
      // By hand, the first message can go on the task list straight away.
      await db().update("enrollments", { id: e.id, state: "active" }, { next_action_at: now() });
      return "Marked as accepted.";
    }
    if (outcome === "declined") {
      await markDeclined(e);
      return "Marked as declined.";
    }
    const action = nextAction(e, lead, await db().list("campaigns"), await getSettings());
    if (action.type !== "invite" && action.type !== "message") throw new Error("Nothing to do for this person yet.");
    await advance(e, lead, action);
    await log(user.name, `linkedin.${action.type}`, "lead", lead.id, "done by hand");
    return "Recorded.";
  });
}

/* ----------------------------------------------- Activities and follow-ups */

const ACTIVITY_TYPES = { call: "Call", meeting: "Meeting", email: "Email by hand", note: "Note" } as const;

/** Logs a call, meeting or note against a lead, and optionally sets the date to follow up. */
export async function logLeadActivity(leadId: string, input: { type: keyof typeof ACTIVITY_TYPES; text: string; followUp?: string }) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    await assertVisible(user, [leadId]);
    if (!(input.type in ACTIVITY_TYPES)) throw new Error("Choose what happened.");
    const text = input.text.trim().slice(0, 1000);
    if (!text) throw new Error("Write a line about what happened.");
    await log(user.name, `lead.${input.type}`, "lead", leadId, text);
    const patch: Partial<Lead> = { updated_at: now() };
    if (input.followUp) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.followUp)) throw new Error("Pick a valid follow-up date.");
      patch.follow_up_at = `${input.followUp}T09:00:00.000Z`;
      patch.follow_up_note = text.slice(0, 200);
    }
    await db().update("leads", { id: leadId }, patch);
    return input.followUp ? `${ACTIVITY_TYPES[input.type]} logged. Follow-up set for ${input.followUp}.` : `${ACTIVITY_TYPES[input.type]} logged.`;
  });
}

export async function setFollowUp(leadId: string, action: "done" | { snoozeDays: number }) {
  return run(async () => {
    const user = await requirePermission("leads.edit");
    await assertVisible(user, [leadId]);
    if (action === "done") {
      await db().update("leads", { id: leadId }, { follow_up_at: null, follow_up_note: "" });
      await log(user.name, "lead.follow_up_done", "lead", leadId);
      return "Follow-up done.";
    }
    const days = Math.min(Math.max(Math.round(action.snoozeDays), 1), 90);
    await db().update("leads", { id: leadId }, { follow_up_at: new Date(Date.now() + days * 86400_000).toISOString() });
    return `Snoozed for ${days} day(s).`;
  });
}

/* ----------------------------------------------------- Assign, merge, match */

/** Gives leads to one person, or back to the shared pool when ownerId is empty. */
export async function assignLeads(ids: string[], ownerId: string | null) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    await assertVisible(user, ids);
    if (ownerId && !(await db().get("profiles", { id: ownerId, active: true }))) throw new Error("That person is not an active team member.");
    await db().update("leads", { id: ids }, { owner_id: ownerId, updated_at: now() });
    await log(user.name, "leads.assigned", "leads", null, `${ids.length} to ${ownerId ?? "the shared pool"}`);
    return `${ids.length} lead(s) ${ownerId ? "assigned" : "moved to the shared pool"}.`;
  });
}

const FILL = ["first_name", "last_name", "title", "company", "company_domain", "website", "phone", "city", "country", "sector", "building_code", "hook", "linkedin_url", "public_identifier", "provider_id", "email", "notes"] as const;

/** Folds one duplicate record into another: everything they did moves across, nothing is lost. */
export async function mergeLeads(keepId: string, dropId: string) {
  return run(async () => {
    const user = await requirePermission("leads.delete");
    if (keepId === dropId) throw new Error("Choose two different leads.");
    await assertVisible(user, [keepId, dropId]);
    const keep = await db().get("leads", { id: keepId });
    const drop = await db().get("leads", { id: dropId });
    if (!keep || !drop) throw new Error("One of the leads no longer exists.");

    const patch: Record<string, unknown> = { updated_at: now(), custom: { ...drop.custom, ...keep.custom } };
    for (const k of FILL) {
      const mine = keep[k];
      const theirs = drop[k];
      if ((mine === null || mine === "" || mine === undefined) && theirs) patch[k] = theirs;
    }
    if (drop.notes && keep.notes && drop.notes !== keep.notes) patch.notes = `${keep.notes}\n${drop.notes}`;
    patch.bucket = Math.min(keep.bucket, drop.bucket);
    if (drop.score != null && (keep.score == null || drop.score > keep.score)) Object.assign(patch, { score: drop.score, score_reason: drop.score_reason, best_campaign: drop.best_campaign });
    if (!keep.owner_id && drop.owner_id) patch.owner_id = drop.owner_id;

    // Their sequences: keep the survivor's own, and stop the duplicate's from sending.
    const dropEnrollments = await db().list("enrollments", { lead_id: dropId });
    const keepChannels = new Set((await db().list("enrollments", { lead_id: keepId })).map((e) => e.channel));
    for (const e of dropEnrollments) {
      if (e.channel === "email" && e.external_id && !isDemo) await removeFromInstantly([e]).catch(() => undefined);
      if (keepChannels.has(e.channel)) await db().remove("enrollments", { id: e.id });
      else await db().update("enrollments", { id: e.id }, { lead_id: keepId });
    }
    // Unique columns must be freed before the survivor takes them.
    await db().update("leads", { id: dropId }, { email: null, public_identifier: null });
    await db().update("leads", { id: keepId }, patch as Partial<Lead>);
    await db().update("messages", { lead_id: dropId }, { lead_id: keepId });
    await db().update("drafts", { lead_id: dropId }, { lead_id: keepId });
    await db().update("prospects", { lead_id: dropId }, { lead_id: keepId });
    await db().update("activity", { entity: "lead", entity_id: dropId }, { entity_id: keepId });
    await db().remove("leads", { id: dropId });
    await log(user.name, "leads.merged", "lead", keepId, `${drop.first_name} ${drop.last_name} merged in`);
    return "Merged into one record.";
  });
}

export interface DuplicateGroup { reason: string; leads: { id: string; name: string; company: string; email: string | null; created_at: string }[] }

/** Possible duplicates: same person at the same company domain, or the same phone number. */
export async function findDuplicates(): Promise<DuplicateGroup[]> {
  const user = await requirePermission("leads.delete");
  const all = await visibleLeads(user);
  const groups = new Map<string, { reason: string; leads: Lead[] }>();
  const add = (key: string, reason: string, l: Lead) => groups.set(key, { reason, leads: [...(groups.get(key)?.leads ?? []), l] });
  for (const l of all) {
    const name = `${l.first_name} ${l.last_name}`.trim().toLowerCase();
    if (name && l.company_domain) add(`n:${name}|${l.company_domain}`, "Same name at the same company", l);
    const phone = l.phone.replace(/\D/g, "");
    if (phone.length >= 7) add(`p:${phone}`, "Same phone number", l);
  }
  const seen = new Set<string>();
  const out: DuplicateGroup[] = [];
  for (const g of groups.values()) {
    if (g.leads.length < 2) continue;
    const sig = g.leads.map((l) => l.id).sort().join();
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ reason: g.reason, leads: g.leads.map((l) => ({ id: l.id, name: `${l.first_name} ${l.last_name}`.trim(), company: l.company, email: l.email, created_at: l.created_at })) });
  }
  return out.slice(0, 50);
}

/**
 * Matches LinkedIn's Connections.csv against the lead list. People you are already connected to
 * need no invitation: they are marked 1st-degree and go straight to a personal message.
 */
export async function matchConnections(rows: { first: string; last: string; url: string; company: string }[]) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    const leads = await visibleLeads(user);
    const slug = (u: string) => u.toLowerCase().match(/linkedin\.com\/in\/([^/?#]+)/)?.[1]?.replace(/\/$/, "") ?? "";
    const bySlug = new Map(leads.filter((l) => l.public_identifier).map((l) => [l.public_identifier!.toLowerCase(), l]));
    const byName = new Map(leads.map((l) => [`${l.first_name} ${l.last_name}|${l.company}`.toLowerCase(), l]));
    let matched = 0;
    let started = 0;
    for (const r of rows.slice(0, 30000)) {
      const lead = bySlug.get(slug(r.url)) ?? byName.get(`${r.first} ${r.last}|${r.company}`.toLowerCase());
      if (!lead || lead.custom.first_degree === "yes") continue;
      matched++;
      await db().update("leads", { id: lead.id }, { custom: { ...lead.custom, first_degree: "yes" } });
      const e = await db().get("enrollments", { lead_id: lead.id, channel: "linkedin" });
      if (e && ["ready", "started"].includes(e.stage) && e.connection_status === "none") {
        await markAccepted(e);
        started++;
      }
    }
    await log(user.name, "leads.connections_matched", "leads", null, `${matched} matched of ${rows.length}`);
    return `${matched} of your leads are already your LinkedIn connections.${started ? ` ${started} skip the invitation and go straight to a message.` : ""}`;
  });
}
