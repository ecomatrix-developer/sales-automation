import "server-only";
import { db } from "../db";
import { log, now } from "../core";
import { upsertLeads, type LeadInput } from "../services/leads";
import { enroll } from "../services/automation";
import type { Lead } from "../types";
import type { Prospect } from "./types";

export interface FunnelChoice {
  email: boolean;
  linkedin: boolean;
  /** Campaign id, or "auto" to use each person's matched service. Email only. */
  campaign: string;
}

const toInput = (p: Prospect): LeadInput => ({
  first_name: p.first_name, last_name: p.last_name, email: p.email ?? "", email_status: p.email_status, title: p.title,
  company: p.company, company_domain: p.company_domain, website: p.website, linkedin_url: p.linkedin_url ?? "",
  phone: p.phone, city: p.city, country: p.country, hook: p.hook, sector: p.industry,
  custom: {
    ...(p.signal ? { signal: p.signal } : {}),
    ...(p.signal_url ? { signal_url: p.signal_url } : {}),
    ...(p.email_source ? { email_source: p.email_source } : {}),
    ...(p.company_linkedin_url ? { company_linkedin: p.company_linkedin_url } : {}),
    found_via: p.source,
  },
});

/**
 * Saves chosen prospects to the master list and puts them in the funnels the user picked.
 * Picking a company means its people.
 */
export async function addToFunnel(ids: string[], choice: FunnelChoice, actor: string) {
  const picked = await db().list("prospects", { id: ids });
  const companies = picked.filter((p) => p.kind === "company");
  const children = companies.length
    ? (await db().list("prospects", { parent_id: companies.map((c) => c.id) })).filter((p) => p.status !== "dismissed" && p.tier !== "reject")
    : [];
  const people = [...new Map([...picked.filter((p) => p.kind === "person"), ...children].map((p) => [p.id, p])).values()];
  if (!people.length) throw new Error("There are no people to add yet. Use “Find contacts” on the selected companies first.");

  const out = { saved: 0, email: 0, linkedin: 0, skipped: [] as string[] };
  const leadIds: { prospect: Prospect; lead: Lead }[] = [];

  for (const p of people) {
    const input = toInput(p);
    const result = await upsertLeads([input], "generated", p.run_id);
    const lead =
      result.created[0] ??
      (p.email ? await db().get("leads", { email: p.email }) : null) ??
      (p.public_identifier ? await db().get("leads", { public_identifier: p.public_identifier }) : null);
    if (!lead) {
      out.skipped.push(`${p.first_name} ${p.last_name}: no email or LinkedIn profile`);
      continue;
    }
    await db().update("leads", { id: lead.id }, {
      score: lead.score ?? p.score, score_reason: lead.score_reason || p.reason, best_campaign: lead.best_campaign ?? p.service,
      hook: lead.hook || p.hook, updated_at: now(),
    });
    await db().update("prospects", { id: p.id }, { status: "added", lead_id: lead.id });
    out.saved++;
    leadIds.push({ prospect: p, lead });
  }
  if (companies.length) await db().update("prospects", { id: companies.map((c) => c.id) }, { status: "added" });

  if (choice.email && leadIds.length) {
    const campaigns = await db().list("campaigns");
    const groups = new Map<string, string[]>();
    for (const { prospect, lead } of leadIds) {
      const campaign = choice.campaign === "auto" ? campaigns.find((c) => c.code === (lead.best_campaign ?? prospect.service)) : campaigns.find((c) => c.id === choice.campaign);
      if (!campaign) {
        out.skipped.push(`${lead.first_name} ${lead.last_name}: no email campaign for service ${prospect.service ?? "?"}`);
        continue;
      }
      groups.set(campaign.id, [...(groups.get(campaign.id) ?? []), lead.id]);
    }
    for (const [campaignId, group] of groups) {
      const res = await enroll(group, "email", campaignId, actor);
      out.email += res.done;
      out.skipped.push(...res.skipped.map((s) => `${s.name}: ${s.reason}`));
    }
  }
  if (choice.linkedin && leadIds.length) {
    const res = await enroll(leadIds.map((x) => x.lead.id), "linkedin", null, actor);
    out.linkedin += res.done;
    out.skipped.push(...res.skipped.map((s) => `${s.name}: ${s.reason}`));
  }
  await log(actor, "leadgen.added", "lead", null, `${out.saved} saved, ${out.email} to email, ${out.linkedin} to LinkedIn`);
  return out;
}
