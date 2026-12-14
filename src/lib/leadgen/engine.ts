import "server-only";
import { db, UniqueViolation } from "../db";
import { env, isDemo } from "../env";
import { getSettings, isMemberId, linkedinIdentifier, log, now } from "../core";
import { instantly } from "../integrations/instantly";
import { classifyBatch, hardReject } from "./classify";
import { demoStep } from "./demo";
import { addToFunnel } from "./funnel";
import { clean, companyKey, companySlug, type Found } from "./normalize";
import { apify, apollo, apolloSearchAllowed } from "./providers";
import { planDiscovery, planEnrich, planExpand, stepJob, usesApify, type Site } from "./sources";
import type { Job, LeadRun, Prospect, RunConfig, RunPhase, Tier } from "./types";

const STEP_MS = 40_000;
const LOCK_MS = 120_000;
const MAX_PARALLEL = 5;

export async function createRun(name: string, config: RunConfig, actor: string): Promise<LeadRun> {
  const { icp } = await getSettings();
  const jobs = planDiscovery(config, icp);
  if (!jobs.length) throw new Error("Nothing to search. Pick at least one source (and add links if you chose Paste links).");
  const [run] = await db().insert("lead_runs", [{
    name: name.slice(0, 120) || "Lead search", config, status: "running", phase: "discover", jobs, focus_ids: null, notes: [],
    locked_until: null, created_by: actor, created_at: now(), updated_at: now(),
  }]);
  await log(actor, "leadgen.started", "run", run.id, `${config.sources.join(", ")} for ${config.services.join(", ")}`);
  return run;
}

export async function cancelRun(id: string, actor: string) {
  const run = await db().get("lead_runs", { id });
  if (!run) return;
  if (!isDemo)
    for (const job of run.jobs.filter((j) => j.status === "running" && usesApify(j) && j.run_id))
      await apify.abort(job.run_id!).catch(() => {});
  await db().update("lead_runs", { id }, { status: "cancelled", updated_at: now() });
  await log(actor, "leadgen.cancelled", "run", id);
}

/** Reads what Apify charged for steps that have finished. The figure can trail the run by a few seconds. */
export async function refreshCosts(run: LeadRun): Promise<LeadRun> {
  const open = run.jobs.filter((j) => usesApify(j) && j.run_id && !j.cost_final);
  if (isDemo || run.status === "running" || !open.length) return run;
  const read = new Map<string, Partial<Job>>();
  await Promise.all(open.map(async (j) => {
    const r = await apify.run(j.run_id!).catch(() => null);
    if (r) read.set(j.id, { cost_usd: r.usageTotalUsd ?? 0, cost_final: Boolean(r.finishedAt) && Date.now() - Date.parse(r.finishedAt!) > 60_000 });
  }));
  if (!read.size) return run;
  const jobs = run.jobs.map((j) => ({ ...j, ...read.get(j.id) }));
  await db().update("lead_runs", { id: run.id, status: run.status }, { jobs });
  return { ...run, jobs };
}

/**
 * Keeps every strong and possible fit under Generated leads, so nothing found is lost. Nothing is
 * contacted. Emails found by a later pass are copied onto leads saved earlier.
 */
async function saveFits(run: LeadRun) {
  const people = await db().list("prospects", { run_id: run.id, kind: "person" });
  for (const p of people.filter((x) => x.status === "added" && x.lead_id && x.email)) {
    const lead = await db().get("leads", { id: p.lead_id! });
    if (lead && !lead.email)
      await db().update("leads", { id: lead.id }, { email: p.email, email_status: p.email_status, updated_at: now() }).catch(() => {});
  }
  const fits = people.filter((p) => p.status === "new" && (p.tier === "hot" || p.tier === "warm") && (p.email || p.public_identifier));
  if (fits.length) await addToFunnel(fits.map((p) => p.id), { email: false, linkedin: false, campaign: "" }, run.created_by);
}

/** Run another pass for rows the user picked: find people at companies, or find emails. */
export async function requestMore(runId: string, ids: string[], what: "people" | "emails", actor: string) {
  const run = await db().get("lead_runs", { id: runId });
  if (!run) throw new Error("Search not found.");
  if (run.status === "running") throw new Error("This search is still running. Wait for it to finish.");
  const all = await db().list("prospects", { run_id: runId });
  const chosen = all.filter((p) => ids.includes(p.id));
  if (!chosen.length) throw new Error("Select some rows first.");
  if (what === "people" && !chosen.some((p) => p.kind === "company")) throw new Error("Select at least one company.");

  // A deliberate request may retry methods that came up empty before.
  for (const p of chosen) await db().update("prospects", { id: p.id }, { tried: p.tried.filter((t) => t === "apollo" || t === "verified") });
  await db().update("lead_runs", { id: runId }, {
    status: "running", phase: what === "people" ? "expand" : "enrich", focus_ids: ids,
    config: { ...run.config, find_emails: true }, locked_until: null, updated_at: now(),
  });
  await log(actor, "leadgen.more", "run", runId, `${what} for ${ids.length} rows`);
}

/* --------------------------------------------------------------- Ingesting */

const fill = (current: Prospect, next: Partial<Prospect>) => {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) {
    if (["id", "run_id", "kind", "dedupe_key", "status", "score", "tier", "tried", "flags", "created_at"].includes(k)) continue;
    const old = current[k as keyof Prospect];
    if (v != null && v !== "" && v !== "unknown" && (old == null || old === "" || old === "unknown")) patch[k] = v;
  }
  return patch as Partial<Prospect>;
};

const keysOf = (p: Partial<Prospect>) =>
  [
    p.dedupe_key,
    p.kind === "person" && p.public_identifier && `li:${p.public_identifier}`,
    p.kind === "person" && p.email && `em:${p.email}`,
    p.kind === "company" && p.company_domain && `d:${p.company_domain}`,
    p.kind === "company" && p.company && `n:${companyKey(p.company)}`,
  ].filter(Boolean) as string[];

function parentFor(p: Partial<Prospect>, companies: Prospect[]) {
  const slug = companySlug(p.company_linkedin_url);
  const key = companyKey(p.company ?? "");
  return (
    (slug && companies.find((c) => companySlug(c.company_linkedin_url) === slug)) ||
    (p.company_domain && companies.find((c) => c.company_domain === p.company_domain)) ||
    (key && companies.find((c) => companyKey(c.company) === key)) ||
    undefined
  );
}

async function addFound(run: LeadRun, phase: RunPhase, found: Found[]) {
  if (!found.length) return;
  const existing = await db().list("prospects", { run_id: run.id });
  const seen = new Map(existing.flatMap((p) => keysOf(p).map((k) => [k, p] as const)));
  const companies = existing.filter((p) => p.kind === "company");
  const perParent = new Map<string, number>();
  existing.forEach((p) => p.parent_id && perParent.set(p.parent_id, (perParent.get(p.parent_id) ?? 0) + 1));
  const fresh: Partial<Prospect>[] = [];

  for (const f of found) {
    let parent: Prospect | undefined;
    if (f.kind === "person") {
      parent = parentFor(clean(f) ?? f, companies);
      if (parent) {
        f.parent_id = parent.id;
        f.company ||= parent.company;
        f.company_domain ||= parent.company_domain;
        f.website ||= parent.website;
        f.company_linkedin_url ||= parent.company_linkedin_url;
        f.country ||= parent.country;
        f.city ||= parent.city;
        f.industry ||= parent.industry;
        f.about = [f.about, parent.about && `Company: ${parent.about}`].filter(Boolean).join(" · ");
        f.signal ||= parent.signal;
        f.signal_url ||= parent.signal_url;
        f.employees ??= parent.employees;
      }
    }
    const p = clean(f);
    if (!p) continue;
    const match = keysOf(p).map((k) => seen.get(k)).find(Boolean);
    if (match) {
      const patch = fill(match, p);
      if (match.id && Object.keys(patch).length) {
        Object.assign(match, patch);
        await db().update("prospects", { id: match.id }, patch);
      }
      continue;
    }
    if (phase === "expand" && parent) {
      const count = perParent.get(parent.id) ?? 0;
      if (count >= run.config.contacts_per_company) continue;
      perParent.set(parent.id, count + 1);
    }
    const row = { ...p, run_id: run.id, created_at: now() };
    fresh.push(row);
    keysOf(row).forEach((k) => seen.set(k, row as Prospect));
  }

  for (let i = 0; i < fresh.length; i += 200) {
    const batch = fresh.slice(i, i + 200);
    try {
      await db().insert("prospects", batch);
    } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
      for (const row of batch) await db().insert("prospects", [row]).catch((x) => { if (!(x instanceof UniqueViolation)) throw x; });
    }
  }
}

/** Adds emails and profile links to people we already have. */
async function applyEnrichment(run: LeadRun, found: Found[]) {
  const people = await db().list("prospects", { run_id: run.id, kind: "person" });
  for (const f of found) {
    const p = clean({ ...f, external_ref: f.external_ref ?? f.id ?? null });
    if (!p) continue;
    const asked = linkedinIdentifier(f.asked);
    const target = people.find(
      (x) => x.id === f.id || (asked && x.public_identifier === asked) || (p.public_identifier && x.public_identifier === p.public_identifier) || (p.external_ref && x.external_ref === p.external_ref),
    );
    if (!target) continue;
    const patch = fill(target, p);
    if (p.public_identifier && isMemberId(target.public_identifier) && !isMemberId(p.public_identifier))
      Object.assign(patch, { public_identifier: p.public_identifier, linkedin_url: p.linkedin_url });
    // Apollo search hides surnames until the record is matched.
    if (p.last_name && p.last_name.length > target.last_name.length && p.last_name[0] === (target.last_name[0] ?? p.last_name[0])) patch.last_name = p.last_name;
    if (patch.email) {
      patch.email_status = p.email_status;
      patch.email_source = p.email_source;
    }
    if (Object.keys(patch).length) {
      Object.assign(target, patch);
      await db().update("prospects", { id: target.id }, patch);
    }
  }
}

const GENERIC = /^(info|hello|contact|sales|admin|office|careers|hr|jobs|support|marketing|accounts|reception|inquiries|enquiries|mail|general)@/i;

/** True only if the address clearly belongs to this person. */
function emailMatches(email: string, first: string, last: string) {
  const local = email.split("@")[0].toLowerCase().replace(/[^a-z]/g, "");
  const f = first.toLowerCase().replace(/[^a-z]/g, "");
  const l = last.toLowerCase().replace(/[^a-z]/g, "");
  if (!f || !local) return false;
  return [f + l, f[0] + l, l + f[0], l + f, f + l[0], f].filter((x) => x.length > 2).includes(local) && (local !== f || f.length > 3);
}

async function applySites(run: LeadRun, phase: RunPhase, sites: Site[]) {
  if (!sites.length) return;
  const rows = await db().list("prospects", { run_id: run.id });
  for (const site of sites.filter((s) => s.domain)) {
    const emails = site.emails.map((e) => e.toLowerCase()).filter((e) => e.endsWith(`@${site.domain}`));
    const page = site.linkedins.find((u) => companySlug(u));
    for (const row of rows.filter((r) => r.company_domain === site.domain)) {
      const patch: Partial<Prospect> = {};
      if (page && !row.company_linkedin_url) patch.company_linkedin_url = `https://www.linkedin.com/company/${companySlug(page)}`;
      if (row.kind === "company") {
        if (!row.phone && site.phones[0]) patch.phone = site.phones[0].slice(0, 40);
        const general = emails.find((e) => GENERIC.test(e));
        if (!row.email && general) Object.assign(patch, { email: general, email_source: "company website (general inbox)" });
      } else if (phase === "enrich" && !row.email) {
        const own = emails.find((e) => !GENERIC.test(e) && emailMatches(e, row.first_name, row.last_name));
        if (own) Object.assign(patch, { email: own, email_source: "company website" });
      }
      if (Object.keys(patch).length) await db().update("prospects", { id: row.id }, patch);
    }
  }
}

/* ------------------------------------------------------------------ Phases */

// Rows picked by hand are worked on even after they were saved; an automatic pass only takes new ones.
const eligible = (run: LeadRun, p: Prospect) =>
  run.focus_ids
    ? p.status !== "dismissed" && (run.focus_ids.includes(p.id) || Boolean(p.parent_id && run.focus_ids.includes(p.parent_id)))
    : p.status === "new" && (p.tier === "hot" || p.tier === "warm");

const note = (run: LeadRun, text: string) => {
  if (!run.notes.includes(text)) run.notes = [...run.notes, text].slice(-20);
};

/** Advances the jobs of the current phase. Returns true once none are left open. */
async function runJobs(run: LeadRun, deadline: number): Promise<boolean> {
  const open = run.jobs.filter((j) => j.phase === run.phase && (j.status === "pending" || j.status === "running"));
  if (!open.length) return true;
  const settings = await getSettings();
  let active = open.filter((j) => j.status === "running").length;

  for (const job of open) {
    if (Date.now() > deadline) break;
    if (job.status === "pending") {
      if (active >= MAX_PARALLEL) continue;
      active++;
    }
    let next: Job;
    try {
      const people = job.kind === "apollo_match" || isDemo ? await db().list("prospects", { run_id: run.id, kind: "person" }) : [];
      const spent = run.jobs.filter((j) => usesApify(j) && j.run_id).reduce((n, j) => n + (j.max_usd ?? 0), 0);
      const result = isDemo
        ? demoStep(job, (await db().list("prospects", { run_id: run.id, kind: "company" })).filter((c) => eligible(run, c)), people.filter((p) => eligible(run, p)))
        : await stepJob(job, { model: settings.ai_model, budgetLeft: run.config.budget_usd - spent, people });
      next = result.job;
      if (run.phase === "enrich") await applyEnrichment(run, result.found);
      else await addFound(run, run.phase, result.found);
      await applySites(run, run.phase, result.sites);
    } catch (e) {
      next = { ...job, status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "Failed" };
    }
    run.jobs = run.jobs.map((j) => (j.id === next.id ? next : j));
    if (next.error) note(run, `${next.label}: ${next.error}`);
    await db().update("lead_runs", { id: run.id }, { jobs: run.jobs, notes: run.notes });
  }
  return false;
}

/**
 * Fills size, industry and LinkedIn page for companies from Maps or the web, which arrive with little
 * to score on. This lookup is the one Apollo call its free plan allows; it uses one credit each.
 */
async function fillCompanies(run: LeadRun, deadline: number) {
  if (isDemo || !env.apolloKey) return;
  const rows = (await db().list("prospects", { run_id: run.id, kind: "company", tier: null }))
    .filter((p) => p.status === "new" && p.company_domain && p.employees == null && !p.tried.includes("apollo_org"))
    .slice(0, 25);
  for (const p of rows) {
    if (Date.now() > deadline) return;
    try {
      const o = (await apollo.org(p.company_domain)).organization;
      const found = o ? clean({
        kind: "company", company: o.name ?? p.company, employees: o.estimated_num_employees ?? null, industry: o.industry, about: o.short_description,
        company_linkedin_url: o.linkedin_url, city: o.city, country: o.country,
      }) : null;
      await db().update("prospects", { id: p.id }, { ...(found ? fill(p, found) : {}), tried: [...p.tried, "apollo_org"] });
    } catch (e) {
      note(run, `Apollo company details: ${e instanceof Error ? e.message.slice(0, 200) : "failed"}`);
      return;
    }
  }
}

const unscored = async (run: LeadRun) => (await db().list("prospects", { run_id: run.id, tier: null })).filter((p) => p.status === "new");

/** Scores everything not yet scored. Returns true when finished. */
async function runScoring(run: LeadRun, deadline: number): Promise<boolean> {
  await fillCompanies(run, deadline - 20_000);
  let pending = await unscored(run);
  if (!pending.length) return true;
  const { icp, ai_model } = await getSettings();
  const [leads, suppression, dismissed] = await Promise.all([db().list("leads"), db().list("suppression"), db().list("prospects", { status: "dismissed" })]);
  const blocked = new Set(suppression.map((s) => `${s.kind}:${s.value}`));
  const knownSlug = new Set(leads.map((l) => l.public_identifier).filter(Boolean));
  const knownEmail = new Set(leads.map((l) => l.email).filter(Boolean));
  const knownDomain = new Set(leads.map((l) => l.company_domain).filter(Boolean));
  const rejectedBefore = new Map(dismissed.map((p) => [p.dedupe_key, p.dismiss_reason]));

  const flagsFor = (p: Prospect) => {
    const flags: string[] = [];
    if ((p.public_identifier && knownSlug.has(p.public_identifier)) || (p.email && knownEmail.has(p.email))) flags.push("already in your leads");
    else if (p.company_domain && knownDomain.has(p.company_domain)) flags.push("company already in your leads");
    const before = rejectedBefore.get(p.dedupe_key);
    if (before) flags.push(`dismissed before: ${before}`);
    return flags;
  };

  const reject = async (p: Prospect, reason: string) =>
    db().update("prospects", { id: p.id }, { score: 0, tier: "reject" as Tier, reason, flags: flagsFor(p) });

  const forAi: Prospect[] = [];
  for (const p of pending) {
    const dnc =
      (p.email && blocked.has(`email:${p.email}`)) || (p.company_domain && blocked.has(`domain:${p.company_domain}`)) || (p.public_identifier && blocked.has(`linkedin:${p.public_identifier}`));
    const why = dnc ? "On your do-not-contact list" : hardReject(p, icp);
    if (why) await reject(p, why);
    else forAi.push(p);
  }

  pending = forAi;
  const spend = { usd: 0 };
  let scored = 0;
  while (pending.length && Date.now() < deadline) {
    const batch = pending.slice(0, 15);
    pending = pending.slice(15);
    const verdicts = await classifyBatch(batch, icp, run.config.services, ai_model, spend);
    scored += batch.length;
    for (const p of batch) {
      const v = verdicts.get(p.id);
      await db().update("prospects", { id: p.id }, v
        ? { ...v, flags: [...flagsFor(p), ...v.flags] }
        : { score: icp.warm - 1, tier: "park" as Tier, service: run.config.services[0], reason: "Could not be scored automatically. Check by hand.", flags: [...flagsFor(p), "not scored"] });
    }
  }
  if (scored) {
    const id = `ai-${run.phase}`;
    const before = run.jobs.find((j) => j.id === id);
    const job: Job = { id, kind: "ai_scoring", phase: run.phase, label: "Claude: scoring results", input: {}, status: "done", offset: 0, found: (before?.found ?? 0) + scored, ai_usd: (before?.ai_usd ?? 0) + spend.usd };
    run.jobs = [...run.jobs.filter((j) => j.id !== id), job];
  }
  return !pending.length;
}

async function runVerification(run: LeadRun, deadline: number): Promise<boolean> {
  if (!run.config.verify_emails) return true;
  if (!isDemo && !env.instantlyKey) {
    note(run, "Emails were not verified: Instantly is not connected.");
    return true;
  }
  const people = (await db().list("prospects", { run_id: run.id, kind: "person" })).filter(
    (p) => p.email && p.status !== "dismissed" && p.tier !== "reject" && p.email_status === "unknown" && !p.tried.includes("verified"),
  );
  if (!people.length) return true;
  let waiting = 0;
  for (const p of people.slice(0, 25)) {
    if (Date.now() > deadline) return false;
    let status: Prospect["email_status"] = "unknown";
    let tried = [...p.tried, "verified"];
    if (isDemo) status = p.email!.length % 5 === 0 ? "risky" : "valid";
    else {
      try {
        const asked = p.tried.filter((t) => t === "verify_wait").length;
        const res = asked ? await instantly.verificationStatus(p.email!) : await instantly.verifyEmail(p.email!);
        if (res.verification_status === "invalid") status = "invalid";
        else if (res.verification_status === "verified") status = res.catch_all === true ? "risky" : "valid";
        else if (asked < 5) {
          tried = [...p.tried, "verify_wait"];
          waiting++;
        }
      } catch (e) {
        note(run, `Email verification: ${e instanceof Error ? e.message.slice(0, 200) : "failed"}`);
      }
    }
    await db().update("prospects", { id: p.id }, { email_status: status, tried });
  }
  return people.length <= 25 && !waiting;
}

async function advancePhase(run: LeadRun, deadline: number): Promise<void> {
  const to = (phase: RunPhase) => {
    run.phase = phase;
    if (phase === "done") {
      run.status = "done";
      run.focus_ids = null;
    }
  };
  const planned = async (plan: { jobs: Job[]; tried: { id: string; tag: string }[] }, rows: Prospect[]) => {
    for (const row of rows) {
      const tags = plan.tried.filter((t) => t.id === row.id).map((t) => t.tag);
      if (tags.length) await db().update("prospects", { id: row.id }, { tried: [...row.tried, ...tags] });
    }
    run.jobs = [...run.jobs, ...plan.jobs];
  };

  switch (run.phase) {
    case "discover":
      if (await runJobs(run, deadline)) {
        const all = run.jobs.filter((j) => j.phase === "discover");
        if (all.length && all.every((j) => j.status === "failed")) {
          run.status = "failed";
        } else to("qualify");
      }
      return;
    case "qualify":
      if (await runScoring(run, deadline)) to(run.config.expand_companies ? "expand" : "enrich");
      return;
    case "expand": {
      if (!(await runJobs(run, deadline))) return;
      const rows = await db().list("prospects", { run_id: run.id });
      const withPeople = new Set(rows.map((p) => p.parent_id).filter(Boolean));
      const companies = rows.filter((p) => p.kind === "company" && eligible(run, p) && (run.focus_ids || !withPeople.has(p.id)));
      if (isDemo) {
        if (companies.length && !run.jobs.some((j) => j.phase === "expand" && j.input.round === (run.focus_ids ?? []).join()))
          run.jobs = [...run.jobs, { id: crypto.randomUUID().slice(0, 8), phase: "expand", kind: "company_employees", label: `Decision makers at ${companies.length} companies`, input: { round: (run.focus_ids ?? []).join() }, status: "pending", offset: 0, found: 0 }];
        else to("qualify_people");
        return;
      }
      const { icp } = await getSettings();
      const plan = planExpand(companies, run.config, icp, await apolloSearchAllowed());
      if (plan.jobs.length) await planned(plan, companies);
      else {
        if (companies.some((c) => !c.tried.includes("people"))) note(run, "Some companies could not be searched for people: they need a LinkedIn page, or a paid Apollo plan.");
        to("qualify_people");
      }
      return;
    }
    case "qualify_people":
      if (await runScoring(run, deadline)) to("enrich");
      return;
    case "enrich": {
      if (!(await runJobs(run, deadline))) return;
      const people = (await db().list("prospects", { run_id: run.id, kind: "person" })).filter((p) => eligible(run, p));
      if (isDemo) {
        const round = `enrich:${(run.focus_ids ?? []).join()}`;
        if (run.config.find_emails && people.some((p) => !p.email) && !run.jobs.some((j) => j.input.round === round))
          run.jobs = [...run.jobs, { id: crypto.randomUUID().slice(0, 8), phase: "enrich", kind: "profile_email", label: `Finding emails for ${people.length} people`, input: { round }, status: "pending", offset: 0, found: 0 }];
        else to("verify");
        return;
      }
      const plan = planEnrich(people, run.config, await apolloSearchAllowed());
      if (plan.jobs.length) await planned(plan, people);
      else to("verify");
      return;
    }
    case "verify":
      if (await runVerification(run, deadline)) to("done");
      return;
    default:
      to("done");
  }
}

/** Moves a search forward. Safe to call from the open page and from cron at the same time. */
export async function stepRun(id: string): Promise<LeadRun | null> {
  const current = await db().get("lead_runs", { id });
  if (!current || current.status !== "running") return current;
  if (current.locked_until && Date.parse(current.locked_until) > Date.now()) return current;
  const lock = new Date(Date.now() + LOCK_MS).toISOString();
  const [run] = await db().update("lead_runs", { id, status: "running", locked_until: current.locked_until }, { locked_until: lock });
  if (!run) return current;

  const deadline = Date.now() + STEP_MS;
  try {
    // Move through quick transitions in one call; stop when waiting on a provider.
    for (let i = 0; i < 6 && run.status === "running" && Date.now() < deadline; i++) {
      const before = `${run.phase}:${run.jobs.length}`;
      await advancePhase(run, deadline);
      if (isDemo || before === `${run.phase}:${run.jobs.length}`) break;
    }
  } catch (e) {
    note(run, e instanceof Error ? e.message.slice(0, 300) : "A step failed.");
    if (run.notes.length > 12) run.status = "failed";
  }

  // Only write back if the user did not cancel while this step ran.
  const [saved] = await db().update("lead_runs", { id, status: "running" }, {
    status: run.status, phase: run.phase, jobs: run.jobs, notes: run.notes, focus_ids: run.focus_ids, locked_until: null, updated_at: now(),
  });
  if (saved?.status === "done") await saveFits(saved).catch((e) => log("system", "leadgen.save_failed", "run", id, (e as Error).message));
  if (saved?.status === "done") await refreshCosts(saved).catch(() => {});
  if (saved?.status === "done") await log("system", "leadgen.finished", "run", id, `${(await db().list("prospects", { run_id: id })).length} results`);
  return saved ?? db().get("lead_runs", { id });
}

export async function stepAllRuns() {
  const runs = await db().list("lead_runs", { status: "running" }, { orderBy: "updated_at", limit: 3 });
  for (const run of runs) await stepRun(run.id);
  return runs.length;
}
