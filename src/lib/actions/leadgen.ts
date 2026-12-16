"use server";

import { run } from "./run";
import { requirePermission } from "../auth";
import { db } from "../db";
import { env, isDemo } from "../env";
import { getSettings, log, saveSettings } from "../core";
import { planSearch, type SearchPlan } from "../leadgen/classify";
import { cancelRun, createRun, requestMore, stepRun } from "../leadgen/engine";
import { apolloSearchAllowed } from "../leadgen/providers";
import { addToFunnel, type FunnelChoice } from "../leadgen/funnel";
import { DISMISS_REASONS, SOURCES, type IcpConfig, type RunConfig, type SourceId } from "../leadgen/types";
import type { LinkedinSequence } from "../types";

const lines = (v: unknown, max = 30) => (Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, max);
const between = (v: unknown, min: number, max: number, fallback: number) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : fallback);

const connected = async () => ({ none: true, apify: isDemo || Boolean(env.apifyToken), apollo: isDemo || (await apolloSearchAllowed()), instantly: isDemo || Boolean(env.instantlyKey) });

/** Checks everything coming from the browser before anything is spent. */
async function checkConfig(input: RunConfig): Promise<RunConfig> {
  const ready = await connected();
  const sources = lines(input.sources).filter((id): id is SourceId => SOURCES.some((s) => s.id === id && ready[s.needs]));
  if (!sources.length) throw new Error("Pick at least one connected source.");
  const services = lines(input.services);
  if (!services.length) throw new Error("Pick at least one service.");
  const countries = lines(input.countries);
  if (!countries.length) throw new Error("Pick at least one country.");
  return {
    services,
    sources,
    countries,
    regions: lines(input.regions, 10),
    keywords: lines(input.keywords, 10),
    titles: lines(input.titles, 15),
    urls: lines(input.urls, 100).filter((u) => /^https?:\/\//i.test(u) || /linkedin\.com\//i.test(u)).map((u) => (/^https?:/i.test(u) ? u : `https://${u}`)),
    limit: between(input.limit, 5, 500, 50),
    expand_companies: Boolean(input.expand_companies),
    contacts_per_company: between(input.contacts_per_company, 1, 5, 3),
    find_emails: Boolean(input.find_emails),
    verify_emails: Boolean(input.verify_emails),
    include_commenters: Boolean(input.include_commenters),
    budget_usd: between(input.budget_usd, 0.5, 100, 5),
  };
}

export async function startSearch(name: string, config: RunConfig) {
  return run<string>(async () => {
    const user = await requirePermission("leads.bulk");
    const created = await createRun(name, await checkConfig(config), user.name);
    await stepRun(created.id);
    return { message: "Search started.", data: created.id };
  });
}

export async function suggestSearch(request: string) {
  return run<SearchPlan>(async () => {
    await requirePermission("leads.bulk");
    if (request.trim().length < 5) throw new Error("Describe who you are looking for.");
    const { icp, ai_model } = await getSettings();
    const ready = await connected();
    const plan = await planSearch(request, icp, SOURCES.filter((s) => ready[s.needs] && s.id !== "urls").map((s) => s.id), ai_model);
    return { message: "Form filled in. Check it, then start the search.", data: plan };
  });
}

export async function stopSearch(id: string) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    await cancelRun(id, user.name);
    return "Search stopped. Results found so far are kept.";
  });
}

export async function deleteSearch(id: string) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    await cancelRun(id, user.name);
    // Leads already saved stay in the master list.
    await db().update("leads", { search_id: id }, { search_id: null });
    await db().remove("prospects", { run_id: id });
    await db().remove("lead_runs", { id });
    await log(user.name, "leadgen.deleted", "run", id);
    return "Search removed.";
  });
}

export async function addProspects(ids: string[], choice: FunnelChoice) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    if (!ids.length) throw new Error("Select some rows first.");
    const out = await addToFunnel(ids.slice(0, 500), choice, user.name);
    const funnels = [choice.email && `${out.email} to the email board`, choice.linkedin && `${out.linkedin} to the LinkedIn board`].filter(Boolean);
    const why = [...new Set(out.skipped.map((s) => s.slice(s.indexOf(": ") + 2)))].slice(0, 3).join("; ");
    return `${out.saved} saved to leads${funnels.length ? `, ${funnels.join(", ")}` : ""}.${why ? ` Some were skipped: ${why}.` : ""}`;
  });
}

export async function dismissProspects(ids: string[], reason: string) {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    if (!DISMISS_REASONS.includes(reason)) throw new Error("Choose a reason.");
    const changed = await db().update("prospects", { id: ids, status: "new" }, { status: "dismissed", dismiss_reason: reason });
    await log(user.name, "leadgen.dismissed", "run", null, `${changed.length} as ${reason}`);
    return `${changed.length} dismissed.`;
  });
}

export async function findMore(runId: string, ids: string[], what: "people" | "emails") {
  return run(async () => {
    const user = await requirePermission("leads.bulk");
    await requestMore(runId, ids, what, user.name);
    await stepRun(runId);
    return what === "people" ? "Looking for decision makers." : "Looking for emails.";
  });
}

export async function saveIcp(icp: IcpConfig) {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    const hot = between(icp.hot, 1, 100, 70);
    const warm = between(icp.warm, 0, 100, 50);
    if (warm >= hot) throw new Error("The strong-fit score must be higher than the possible-fit score.");
    const profiles = icp.profiles.slice(0, 20).map((p) => ({
      code: String(p.code).slice(0, 10), name: String(p.name).slice(0, 100), enabled: Boolean(p.enabled),
      company_types: lines(p.company_types), titles: lines(p.titles), keywords: lines(p.keywords), post_keywords: lines(p.post_keywords), web_queries: lines(p.web_queries),
    }));
    const countries = lines(icp.countries);
    if (!countries.length) throw new Error("Keep at least one country.");
    await saveSettings({
      icp: {
        countries, exclude_titles: lines(icp.exclude_titles, 60), exclude_keywords: lines(icp.exclude_keywords, 60),
        min_employees: between(icp.min_employees, 0, 1000, 10), hot, warm, rules: String(icp.rules).slice(0, 5000), profiles,
      },
    });
    await log(user.name, "icp.saved", "workspace");
    return "Saved. New searches use these rules.";
  });
}

export async function saveSequence(sequence: LinkedinSequence, approve: boolean) {
  return run(async () => {
    const user = await requirePermission("campaigns.manage");
    const note = String(sequence.note).slice(0, 600);
    if (note.length > 300) throw new Error("The connection note is over 300 characters.");
    const messages = sequence.messages.slice(0, 6).map((m, i) => ({
      day: i === 0 ? 0 : between(m.day, 1, 60, 7), body: String(m.body).trim().slice(0, 2000),
      ...(/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time ?? "") ? { time: m.time } : {}),
    }));
    if (!messages.length || messages.some((m) => !m.body)) throw new Error("Every message needs some text.");
    // Any edit needs approval again, so nothing unreviewed is ever sent.
    await saveSettings({ linkedin_sequence: { note, messages }, linkedin_sequence_approved: approve });
    await log(user.name, approve ? "linkedin.sequence_approved" : "linkedin.sequence_saved", "workspace");
    return approve ? "Approved. LinkedIn cards can now be started." : "Saved. Approve it before starting LinkedIn outreach.";
  });
}
