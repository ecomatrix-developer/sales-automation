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
    if (user.role === "manager" && out.created[0]) await db().update("leads", { id: out.created[0].id }, { owner_id: user.id });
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

export async function startCards(enrollmentIds: string[]) {
  return run(async () => {
    const user = await requirePermission("automation.run");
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
  const masked = user.role === "developer";
  const enrollments = await db().list("enrollments", { lead_id: leadId });
  // Instantly does the sending, so ask it what has gone to this person.
  if (!isDemo && !masked && lead.email && enrollments.some((e) => e.channel === "email" && e.external_id))
    await syncSentEmails(lead.email).catch((e: Error) => console.error("sent mail:", e.message));
  return {
    lead,
    enrollments,
    sequences: masked ? [] : await sequencesFor(lead, enrollments),
    canDelete: can(user.role, "leads.delete"),
    messages: masked ? [] : await db().list("messages", { lead_id: leadId }, { orderBy: "created_at" }),
    drafts: masked ? [] : (await db().list("drafts", { lead_id: leadId, status: ["pending", "failed"] })).map((d) => ({ ...d, token_hash: null })),
    campaigns: (await db().list("campaigns", {}, { orderBy: "code" })).map((c) => ({ id: c.id, code: c.code, name: c.name })),
    activity: await db().list("activity", { entity: "lead", entity_id: leadId }, { orderBy: "created_at", desc: true, limit: 30 }),
    canSend: can(user.role, "replies.send") || (user.role === "manager" && (await getSettings()).managers_can_approve),
    canEdit: can(user.role, "leads.edit"),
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
