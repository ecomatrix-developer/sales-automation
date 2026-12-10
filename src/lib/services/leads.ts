import "server-only";
import { db, UniqueViolation } from "../db";
import { companyDomainFromEmail, linkedinIdentifier, normDomain, normEmail, now } from "../core";
import type { Lead } from "../types";

export type LeadInput = Partial<Record<Exclude<keyof Lead, "custom">, string>> & { full_name?: string; custom?: Record<string, string> };

export function buildLead(input: LeadInput, source: Lead["source"]): Partial<Lead> | null {
  const email = normEmail(input.email);
  const public_identifier = linkedinIdentifier(input.linkedin_url);
  const [first = "", ...rest] = (input.full_name ?? "").trim().split(/\s+/);
  const first_name = (input.first_name || first).trim();
  const last_name = (input.last_name || rest.join(" ")).trim();
  if (!email && !public_identifier && !input.provider_id && !(first_name && input.company)) return null;
  const clean = (v?: string) => (v ?? "").toString().trim().slice(0, 500);
  return {
    first_name,
    last_name,
    email,
    email_status: (["valid", "risky", "invalid"].includes(input.email_status ?? "") ? input.email_status : "unknown") as Lead["email_status"],
    title: clean(input.title),
    company: clean(input.company),
    company_domain: normDomain(input.company_domain || input.website) || companyDomainFromEmail(email),
    website: clean(input.website),
    linkedin_url: public_identifier ? `https://www.linkedin.com/in/${public_identifier}` : null,
    public_identifier,
    provider_id: clean(input.provider_id) || null,
    phone: clean(input.phone),
    city: clean(input.city),
    country: clean(input.country),
    sector: clean(input.sector),
    building_code: clean(input.building_code),
    hook: clean(input.hook),
    score: null,
    score_reason: "",
    best_campaign: null,
    source,
    search_id: null,
    bucket: [1, 2, 3].includes(Number(input.bucket)) ? Number(input.bucket) : 3,
    owner_id: null,
    notes: clean(input.notes),
    custom: input.custom ?? {},
    created_at: now(),
    updated_at: now(),
  };
}

/** One record per email / LinkedIn profile. A lower bucket (closer relationship) wins. */
export async function upsertLeads(inputs: LeadInput[], source: Lead["source"], searchId: string | null = null) {
  const existing = await db().list("leads");
  const byEmail = new Map(existing.filter((l) => l.email).map((l) => [l.email!, l]));
  const bySlug = new Map(existing.filter((l) => l.public_identifier).map((l) => [l.public_identifier!, l]));
  const byProvider = new Map(existing.filter((l) => l.provider_id).map((l) => [l.provider_id!, l]));
  const fresh: Partial<Lead>[] = [];
  let merged = 0;
  let skipped = 0;
  for (const input of inputs) {
    const lead = buildLead(input, source);
    if (!lead) {
      skipped++;
      continue;
    }
    const match =
      (lead.email && byEmail.get(lead.email)) ||
      (lead.public_identifier && bySlug.get(lead.public_identifier)) ||
      (lead.provider_id && byProvider.get(lead.provider_id));
    if (match) {
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(lead)) {
        if (v && !match[k as keyof Lead] && !["source", "created_at"].includes(k)) patch[k] = v;
      }
      if (lead.bucket! < match.bucket) patch.bucket = lead.bucket;
      if (match.id && Object.keys(patch).length) await db().update("leads", { id: match.id }, { ...patch, updated_at: now() });
      merged++;
      continue;
    }
    lead.search_id = searchId;
    fresh.push(lead);
    const stub = lead as Lead;
    if (lead.email) byEmail.set(lead.email, stub);
    if (lead.public_identifier) bySlug.set(lead.public_identifier, stub);
    if (lead.provider_id) byProvider.set(lead.provider_id, stub);
  }
  let created: Lead[] = [];
  for (let i = 0; i < fresh.length; i += 500) {
    try {
      created = created.concat(await db().insert("leads", fresh.slice(i, i + 500)));
    } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
      for (const row of fresh.slice(i, i + 500)) {
        try {
          created = created.concat(await db().insert("leads", [row]));
        } catch (inner) {
          if (!(inner instanceof UniqueViolation)) throw inner;
          merged++;
        }
      }
    }
  }
  return { created, merged, skipped };
}
