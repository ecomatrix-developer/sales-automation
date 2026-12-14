import "server-only";
import { env } from "../env";
import { isMemberId, linkedinIdentifier } from "../core";
import { instantly } from "../integrations/instantly";
import { apify, apollo, type ApifyItem, type ApolloOrg, type ApolloPerson } from "./providers";
import { extractFromPage, extractFromResults, type Extracted } from "./classify";
import { companyDomain, companySlug, splitName, type Found } from "./normalize";
import type { IcpConfig, Job, JobKind, Prospect, RunConfig, RunPhase, SourceId } from "./types";

/* ----------------------------------------------------------------- Helpers */

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (...values: unknown[]) => String(values.find((v) => typeof v === "string" && v.trim()) ?? "").trim();
const num = (v: unknown) => (typeof v === "number" ? v : null);
const uniq = (list: string[]) => [...new Set(list.map((x) => x.trim()).filter(Boolean))];
const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const COUNTRY_CODE: Record<string, string> = { Canada: "ca", "United States": "us", India: "in", "United Kingdom": "gb", Australia: "au", Singapore: "sg", "United Arab Emirates": "ae" };

/** "BIM Manager at Acme | LEED AP" → title and company. */
function headline(text: string) {
  const first = text.split(/\s*[|•·]\s*/)[0] ?? "";
  const [title = "", company = ""] = first.split(/\s+(?:at|@|chez)\s+/i);
  return { title: title.trim(), company: company.split(/,|\s-\s/)[0].trim() };
}

function newJob(kind: JobKind, phase: RunPhase, label: string, input: Obj, maxUsd?: number): Job {
  return { id: crypto.randomUUID().slice(0, 8), kind, phase, label, input, status: "pending", offset: 0, found: 0, max_usd: maxUsd };
}
/** LinkedIn searches also charge for each page of results, however few are kept. */
const SEARCH_PAGE = 0.1;
/** A generous ceiling for one actor run, from its listed price per 1,000. */
const cap = (results: number, per1000: number) => Math.max(0.1, Math.round(((results * per1000) / 1000) * 150) / 100);

const wanted = (config: RunConfig, icp: IcpConfig, key: "company_types" | "titles" | "keywords" | "post_keywords" | "web_queries") => {
  const custom = key === "titles" ? config.titles : [];
  if (custom.length) return uniq(custom);
  // Round-robin across services so each gets a share even when the list is cut.
  const lists = icp.profiles.filter((p) => config.services.includes(p.code)).map((p) => p[key]);
  const out: string[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) lists.forEach((l) => l[i] && out.push(l[i]));
  return uniq(out);
};
const locations = (config: RunConfig) => (config.regions.length ? config.regions : config.countries);

/* ---------------------------------------------------------------- Planning */

export function planDiscovery(config: RunConfig, icp: IcpConfig): Job[] {
  const jobs: Job[] = [];
  const limit = config.limit;
  const where = locations(config);
  const extra = config.keywords;

  for (const source of config.sources) {
    if (source === "linkedin_posts") {
      const queries = uniq([...extra, ...wanted(config, icp, "post_keywords")]).slice(0, 8);
      jobs.push(newJob(source, "discover", `LinkedIn posts: ${queries.slice(0, 3).join(", ")}…`, {
        searchQueries: queries, maxPosts: Math.ceil(limit / queries.length), postedLimit: "month", sortBy: "relevance",
        scrapeComments: config.include_commenters, maxComments: config.include_commenters ? 10 : 0, scrapeReactions: false,
      }, cap(limit * (config.include_commenters ? 5 : 1), 2)));
    }
    if (source === "linkedin_companies") {
      const types = uniq([...extra, ...wanted(config, icp, "company_types")]).slice(0, 6);
      for (const type of types)
        jobs.push(newJob(source, "discover", `LinkedIn companies: ${type}`, { scraperMode: "full", searchQuery: type, locations: where, maxItems: Math.ceil(limit / types.length) }, cap(Math.ceil(limit / types.length), 4)));
    }
    if (source === "linkedin_people") {
      jobs.push(newJob(source, "discover", "LinkedIn people by title", {
        profileScraperMode: "Short", currentJobTitles: wanted(config, icp, "titles").slice(0, 10), locations: where,
        ...(extra.length ? { searchQuery: extra.join(" ") } : {}), maxItems: limit,
      }, cap(limit, 8) + SEARCH_PAGE * Math.ceil(limit / 25)));
    }
    if (source === "google_maps") {
      const types = uniq([...extra, ...wanted(config, icp, "company_types")]).slice(0, 6);
      const places = where.slice(0, 5);
      const each = Math.max(5, Math.ceil(limit / (types.length * places.length)));
      for (const place of places)
        jobs.push(newJob(source, "discover", `Google Maps: ${place}`, { searchStringsArray: types, locationQuery: place, maxCrawledPlacesPerSearch: each, language: "en" }, cap(each * types.length, 4)));
    }
    if (source === "web_search") {
      const place = where[0] ?? "";
      const queries = uniq([...extra, ...wanted(config, icp, "web_queries")]).slice(0, 8).map((q) => (q.includes(place) ? q : `${q} ${place}`));
      jobs.push(newJob(source, "discover", "Blogs, news, hiring and tenders", { queries: queries.join("\n"), maxPagesPerQuery: 1, countryCode: COUNTRY_CODE[config.countries[0]] ?? "ca" }, cap(queries.length, 5)));
    }
    if (source === "apollo_companies") {
      jobs.push(newJob(source, "discover", "Apollo companies", {
        q_organization_keyword_tags: uniq([...extra, ...wanted(config, icp, "company_types"), ...wanted(config, icp, "keywords").slice(0, 4)]).slice(0, 10),
        organization_locations: where, organization_num_employees_ranges: ["11,50", "51,200", "201,500", "501,1000"], limit,
      }));
    }
    if (source === "apollo_people") {
      jobs.push(newJob(source, "discover", "Apollo people", {
        person_titles: wanted(config, icp, "titles").slice(0, 10), organization_locations: where,
        ...(extra.length ? { q_keywords: extra.join(" ") } : {}), limit,
      }));
    }
    if (source === "instantly") {
      jobs.push(newJob(source, "discover", "Instantly SuperSearch", {
        search_filters: {
          title: { include: wanted(config, icp, "titles").slice(0, 10) },
          locations: config.countries.map((country) => ({ country })),
          keyword_filter: { include: uniq([...extra, ...wanted(config, icp, "keywords").slice(0, 3)]).join(" OR ") },
        },
        limit: Math.min(limit, 500),
      }));
    }
    if (source === "urls" && config.urls.length) {
      const profiles = config.urls.filter((u) => linkedinIdentifier(u));
      const rest = config.urls.filter((u) => !linkedinIdentifier(u));
      if (profiles.length && env.apifyToken)
        jobs.push(newJob("profile_email", "discover", `${profiles.length} LinkedIn profiles`, profileInput(profiles, config.find_emails), cap(profiles.length, 10)));
      else if (profiles.length) jobs.push(newJob("urls", "discover", "Pasted profiles", { urls: profiles }));
      if (rest.length) jobs.push(newJob("urls", "discover", `${rest.length} pasted pages`, { urls: rest }));
    }
  }
  return jobs;
}

const profileInput = (urls: string[], withEmail: boolean) => ({
  profileScraperMode: withEmail ? "Profile details + email search ($10 per 1k)" : "Profile details no email ($4 per 1k)",
  urls,
});

/**
 * Finds the people inside approved companies, in two passes:
 * 1. companies with no LinkedIn page: read their website to find it;
 * 2. pull decision makers from the LinkedIn page, or from Apollo by domain.
 */
export function planExpand(companies: Prospect[], config: RunConfig, icp: IcpConfig, apolloOn: boolean): { jobs: Job[]; tried: { id: string; tag: string }[] } {
  const jobs: Job[] = [];
  const tried: { id: string; tag: string }[] = [];
  const mark = (list: Prospect[], tag: string) => list.forEach((p) => tried.push({ id: p.id, tag }));
  const titles = wanted(config, icp, "titles").slice(0, 12);
  const open = companies.filter((c) => !c.tried.includes("people"));

  const needPage = open.filter((c) => !c.company_linkedin_url && c.website && !c.tried.includes("website"));
  if (needPage.length && env.apifyToken) {
    for (const group of chunk(needPage, 40))
      jobs.push(newJob("website_contacts", "expand", `Reading ${group.length} company websites`, websiteInput(group), cap(group.length * 5, 1)));
    mark(needPage, "website");
    return { jobs, tried };
  }

  const viaLinkedin = env.apifyToken ? open.filter((c) => c.company_linkedin_url) : [];
  for (const group of chunk(viaLinkedin, 25))
    jobs.push(newJob("company_employees", "expand", `Decision makers at ${group.length} companies`, {
      companies: group.map((c) => c.company_linkedin_url), jobTitles: titles, profileScraperMode: "Short ($4 per 1k)",
      maxItems: group.length * config.contacts_per_company, maxItemsPerCompany: config.contacts_per_company, companyBatchMode: "one_by_one",
    }, cap(group.length * config.contacts_per_company, 8) + group.length * SEARCH_PAGE));

  const viaApollo = apolloOn ? open.filter((c) => !viaLinkedin.includes(c) && c.company_domain) : [];
  for (const group of chunk(viaApollo, 10))
    jobs.push(newJob("apollo_people", "expand", `Apollo contacts at ${group.length} companies`, {
      q_organization_domains_list: group.map((c) => c.company_domain), person_titles: titles, limit: group.length * config.contacts_per_company,
    }));
  mark([...viaLinkedin, ...viaApollo], "people");
  return { jobs, tried };
}

const websiteInput = (list: Prospect[]) => ({
  startUrls: list.map((p) => ({ url: p.website || `https://${p.company_domain}` })),
  maxRequestsPerStartUrl: 6, maxDepth: 1, sameDomain: true, mergeContacts: true, proxyConfig: { useApifyProxy: true },
});

/** Email finding is a waterfall: each pass only handles people the previous one missed. */
export function planEnrich(people: Prospect[], config: RunConfig, apolloOn: boolean): { jobs: Job[]; tried: { id: string; tag: string }[] } {
  const done = (list: Prospect[], tag: string, jobs: Job[]) => ({ jobs, tried: list.map((p) => ({ id: p.id, tag })) });

  // Names and profile links come first: some search results are only partial.
  const partial = people.filter((p) => apolloOn && p.external_ref?.startsWith("apollo:") && !p.tried.includes("apollo"));
  const missing = config.find_emails ? people.filter((p) => !p.email) : [];

  const forApollo = apolloOn
    ? [...new Set([...partial, ...missing.filter((p) => !p.tried.includes("apollo") && (p.linkedin_url || (p.last_name && (p.company_domain || p.company))))])]
    : [];
  if (forApollo.length)
    return done(forApollo, "apollo", chunk(forApollo, 50).map((g) => newJob("apollo_match", "enrich", `Apollo lookup for ${g.length} people`, { ids: g.map((p) => p.id) })));

  // Search results carry a temporary-looking id link; reading the profile gives the real one.
  const opaque = people.filter((p) => isMemberId(p.public_identifier));
  const forProfile = env.apifyToken ? [...new Set([...missing.filter((p) => p.linkedin_url), ...opaque])].filter((p) => !p.tried.includes("profile")) : [];
  if (forProfile.length)
    return done(forProfile, "profile", chunk(forProfile, 100).map((g) => newJob("profile_email", "enrich", `Checking ${g.length} LinkedIn profiles`, profileInput(g.map((p) => p.linkedin_url!), config.find_emails), cap(g.length, config.find_emails ? 10 : 4))));

  const forSite = env.apifyToken ? missing.filter((p) => (p.company_domain || p.website) && !p.tried.includes("site_email")) : [];
  if (forSite.length) {
    const byDomain = [...new Map(forSite.map((p) => [p.company_domain || p.website, p])).values()];
    return done(forSite, "site_email", chunk(byDomain, 40).map((g) => newJob("website_contacts", "enrich", `Searching ${g.length} websites for emails`, websiteInput(g), cap(g.length * 6, 1))));
  }
  return { jobs: [], tried: [] };
}

/* ----------------------------------------------------------------- Mappers */

function mapPost(item: ApifyItem): Found | null {
  const comment = String(item.type ?? "").includes("comment");
  const who = obj(item.author ?? item.actor);
  const url = str(who.linkedinUrl, who.url);
  const name = str(who.name);
  if (!name) return null;
  const quote = str(item.content, item.commentary, item.text).replace(/\s+/g, " ").slice(0, 400);
  const signal = quote ? `${comment ? "Commented" : "Posted"} on LinkedIn: “${quote}”` : "Engaged with a relevant LinkedIn post";
  const signal_url = str(item.linkedinUrl, item.postUrl, item.url);
  if (/linkedin\.com\/(company|school|showcase)\//i.test(url))
    return { kind: "company", company: name, company_linkedin_url: url, website: str(who.website), about: str(who.info), source: "linkedin_posts", signal, signal_url };
  const role = headline(str(who.info, who.headline, who.position));
  return {
    kind: "person", ...splitName(name), ...role, linkedin_url: str(who.publicIdentifier) ? `https://www.linkedin.com/in/${str(who.publicIdentifier)}` : url,
    about: str(who.info, who.headline), source: "linkedin_posts", signal, signal_url,
  };
}

function mapCompany(item: ApifyItem): Found {
  const places = arr(item.locations).map(obj);
  const hq = places.find((l) => l.headquarter) ?? places[0] ?? {};
  const parsed = obj(hq.parsed);
  return {
    kind: "company", company: str(item.name), company_linkedin_url: str(item.linkedinUrl), website: str(item.website, item.websiteUrl), phone: str(item.phone),
    employees: num(item.employeeCount), about: [str(item.description), arr(item.specialities).join(", ")].filter(Boolean).join(" · "),
    industry: str(...arr(item.industries).map((i) => (typeof i === "string" ? i : obj(i).name))), city: str(hq.city, parsed.city), country: str(hq.country, parsed.countryCode),
    source: "linkedin_companies",
  };
}

function mapProfile(item: ApifyItem, source: SourceId | "company_employees"): Found {
  const location = obj(item.location);
  const parsed = obj(location.parsed);
  const position = obj(arr(item.currentPosition)[0] ?? arr(item.currentPositions)[0] ?? arr(item.experience)[0]);
  const head = headline(str(item.headline, item.position));
  const slug = str(item.publicIdentifier);
  const emails = arr(item.emails).map((e) => (typeof e === "string" ? { email: e } : obj(e)));
  const best = emails.find((e) => e.status === "valid" && !e.catchAllDomain) ?? emails[0] ?? {};
  const email = str(item.email, item.workEmail, best.email, best.address);
  const askedCompanies = arr(obj(obj(item._meta).query).currentCompanies);
  return {
    kind: "person",
    first_name: str(item.firstName), last_name: str(item.lastName),
    title: str(position.position, position.title, head.title), company: str(position.companyName, head.company),
    company_linkedin_url: str(askedCompanies.length === 1 ? askedCompanies[0] : "", position.companyLinkedinUrl, position.companyLink),
    linkedin_url: slug ? `https://www.linkedin.com/in/${slug}` : str(item.linkedinUrl, item.profileUrl),
    email, email_source: email ? "LinkedIn email search" : "",
    email_status: best.status === "valid" ? (best.catchAllDomain ? "risky" : "valid") : "unknown",
    // The profile reader answers with a different id and link, so keep the link we asked about.
    asked: str(obj(item.originalQuery).url),
    city: str(parsed.city, location.linkedinText, typeof item.location === "string" ? item.location : ""),
    country: str(parsed.countryFull, parsed.country, location.countryCode, parsed.countryCode),
    about: str(item.about, item.headline), source,
  };
}

function mapPlace(item: ApifyItem): Found {
  return {
    kind: "company", company: str(item.title), website: str(item.website), phone: str(item.phone), city: str(item.city), country: str(item.countryCode),
    industry: str(item.categoryName), about: arr(item.categories).join(", "), source: "google_maps", signal: str(item.categoryName) ? `Listed as ${str(item.categoryName)}` : "", signal_url: str(item.url),
  };
}

function fromExtracted(r: Extracted, source: SourceId): Found | null {
  const signal_url = r.source_url;
  if (r.kind === "person" && r.person_name)
    return { kind: "person", ...splitName(r.person_name), title: r.title, company: r.company, website: companyDomain(r.website) ? r.website : "", linkedin_url: r.linkedin_url, city: r.city, country: r.country, signal: r.signal, signal_url, source };
  if (!r.company) return null;
  return { kind: "company", company: r.company, website: r.website, company_linkedin_url: r.linkedin_url, city: r.city, country: r.country, signal: r.signal, signal_url, source };
}

const mapOrg = (o: ApolloOrg): Found => ({
  kind: "company", company: o.name, website: o.website_url || (o.primary_domain ? `https://${o.primary_domain}` : ""), company_domain: o.primary_domain,
  company_linkedin_url: o.linkedin_url, industry: o.industry, employees: o.estimated_num_employees ?? null, city: o.city, country: o.country,
  about: o.short_description, source: "apollo_companies",
});

const mapApolloPerson = (p: ApolloPerson, source: SourceId | "company_employees"): Found => ({
  kind: "person", first_name: p.first_name, last_name: p.last_name ?? "", title: p.title, company: p.organization?.name,
  company_domain: p.organization?.primary_domain, website: p.organization?.website_url, company_linkedin_url: p.organization?.linkedin_url,
  linkedin_url: p.linkedin_url, email: p.email, email_source: p.email ? "Apollo" : "", email_status: p.email_status === "verified" ? "valid" : "unknown",
  city: p.city, country: p.country, external_ref: `apollo:${p.id}`, source,
});

/* --------------------------------------------------------------- Execution */

export interface Site {
  domain: string;
  emails: string[];
  linkedins: string[];
  phones: string[];
}
export interface StepResult {
  job: Job;
  found: Found[];
  sites: Site[];
}

const ACTORS: Partial<Record<JobKind, string>> = {
  linkedin_posts: "harvestapi~linkedin-post-search",
  linkedin_companies: "harvestapi~linkedin-company-search",
  linkedin_people: "harvestapi~linkedin-profile-search",
  google_maps: "compass~crawler-google-places",
  web_search: "apify~google-search-scraper",
  company_employees: "harvestapi~linkedin-company-employees",
  profile_email: "harvestapi~linkedin-profile-scraper",
  website_contacts: "vdrmota~contact-info-scraper",
};
export const usesApify = (job: Job) => Boolean(ACTORS[job.kind]);

/** Apify refuses a run of these actors with a lower spending ceiling. It is a ceiling, not the price. */
const MIN_CEILING: Partial<Record<JobKind, number>> = { google_maps: 0.5, web_search: 0.5, website_contacts: 0.5 };

const FINISHED = ["SUCCEEDED", "FAILED", "TIMED-OUT", "ABORTED"];
const MAX_MINUTES = 15;

async function readItems(job: Job, items: ApifyItem[], model: string, spend: { usd: number }): Promise<{ found: Found[]; sites: Site[] }> {
  const found: (Found | null)[] = [];
  const sites: Site[] = [];
  switch (job.kind) {
    case "linkedin_posts": found.push(...items.map(mapPost)); break;
    case "linkedin_companies": found.push(...items.map(mapCompany)); break;
    case "linkedin_people": found.push(...items.map((i) => mapProfile(i, "linkedin_people"))); break;
    case "company_employees": found.push(...items.map((i) => mapProfile(i, "company_employees"))); break;
    case "profile_email": found.push(...items.map((i) => mapProfile(i, "urls"))); break;
    case "google_maps": found.push(...items.map(mapPlace)); break;
    case "web_search": {
      const results = items.flatMap((page) => arr(page.organicResults).map(obj).map((r) => ({ title: str(r.title), url: str(r.url), description: str(r.description) })));
      found.push(...(await extractFromResults(results, model, spend)).map((r) => fromExtracted(r, "web_search")));
      break;
    }
    case "website_contacts":
      for (const i of items)
        sites.push({
          domain: companyDomain(i.domain) || companyDomain(i.originalStartUrl),
          emails: arr(i.emails).map(String), linkedins: arr(i.linkedIns).map(String), phones: arr(i.phones).map(String),
        });
      break;
  }
  return { found: found.filter((f): f is Found => Boolean(f)), sites };
}

async function stepApify(job: Job, model: string, budgetLeft: number): Promise<StepResult> {
  const none = { found: [], sites: [] };
  if (job.status === "pending") {
    const max = Math.min(job.max_usd ?? 1, budgetLeft);
    if (max < 0.05) return { job: { ...job, status: "failed", max_usd: 0, error: "Spending limit for this search reached." }, ...none };
    const run = await apify.start(ACTORS[job.kind]!, job.input, Math.max(max, MIN_CEILING[job.kind] ?? 0));
    return { job: { ...job, status: "running", run_id: run.id, dataset_id: run.defaultDatasetId, max_usd: max, started_at: new Date().toISOString() }, ...none };
  }
  const { status } = await apify.run(job.run_id!);
  if (!FINISHED.includes(status)) {
    if (Date.now() - Date.parse(job.started_at!) > MAX_MINUTES * 60_000) await apify.abort(job.run_id!);
    return { job, ...none };
  }
  // Web results go through the AI, so they are read in smaller pages.
  const size = job.kind === "web_search" ? 4 : 200;
  const items = await apify.items(job.dataset_id!, job.offset, size);
  const spend = { usd: 0 };
  const out = await readItems(job, items, model, spend);
  job = { ...job, ai_usd: (job.ai_usd ?? 0) + spend.usd };
  const finished = items.length < size;
  const total = job.found + out.found.length + out.sites.length;
  const failed = finished && status !== "SUCCEEDED" && !total;
  const words = String(job.input.searchQuery ?? "").split(" ");
  if (job.kind === "linkedin_companies" && finished && !failed && !total && words.length > 1)
    return { job: { ...job, status: "pending", offset: 0, input: { ...job.input, searchQuery: words.slice(0, -1).join(" ") } }, ...out };
  return {
    job: { ...job, offset: job.offset + items.length, found: total, status: finished ? (failed ? "failed" : "done") : "running", error: failed ? `Apify run ${status.toLowerCase()}` : undefined },
    ...out,
  };
}

async function stepApollo(job: Job): Promise<StepResult> {
  const { limit, ...query } = job.input as Record<string, string[] | string> & { limit: number };
  const perPage = Math.min(100, limit);
  const page = job.offset + 1;
  let found: Found[];
  if (job.kind === "apollo_companies") {
    const res = await apollo.companies({ ...query, page, per_page: perPage });
    found = [...(res.organizations ?? []), ...(res.accounts ?? [])].map(mapOrg);
  } else {
    const res = await apollo.people({ ...query, page, per_page: perPage });
    found = (res.people ?? []).map((p) => mapApolloPerson({ ...p, last_name: p.last_name ?? "" }, job.phase === "expand" ? "company_employees" : "apollo_people"));
  }
  const total = job.found + found.length;
  const finished = found.length < perPage || total >= limit || page >= 10;
  return { job: { ...job, offset: page, found: total, status: finished ? "done" : "running" }, found: found.slice(0, limit - job.found), sites: [] };
}

async function stepMatch(job: Job, people: Prospect[]): Promise<StepResult> {
  const ids = (job.input.ids as string[]).slice(job.offset, job.offset + 10);
  const batch = ids.map((id) => people.find((p) => p.id === id)).filter((p): p is Prospect => Boolean(p));
  const details = batch.map((p): Record<string, string> =>
    p.external_ref?.startsWith("apollo:") ? { id: p.external_ref.slice(7) }
    : p.linkedin_url ? { linkedin_url: p.linkedin_url }
    : { first_name: p.first_name, last_name: p.last_name, ...(p.company_domain ? { domain: p.company_domain } : { organization_name: p.company }) });
  const res = details.length ? await apollo.match(details) : { matches: [] };
  // Matches come back in request order; unmatched entries are null.
  const found = (res.matches ?? []).flatMap((m, i) => (m && batch[i] ? [{ ...mapApolloPerson(m, batch[i].source as SourceId), id: batch[i].id }] : []));
  const offset = job.offset + ids.length;
  return { job: { ...job, offset, found: job.found + found.filter((f) => f.email).length, status: offset >= (job.input.ids as string[]).length ? "done" : "running" }, found, sites: [] };
}

async function stepInstantly(job: Job): Promise<StepResult> {
  const limit = job.input.limit as number;
  if (job.status === "pending") {
    const res = await instantly.enrichSearch({
      search_filters: job.input.search_filters as Obj, limit, list_name: `Lead finder ${new Date().toISOString().slice(0, 16)}`,
      work_email_enrichment: true, skip_rows_without_email: false,
    });
    return { job: { ...job, status: "running", run_id: res.resource_id, started_at: new Date().toISOString() }, found: [], sites: [] };
  }
  const items = [];
  let cursor: string | undefined;
  do {
    const page = await instantly.listLeads({ list_id: job.run_id, starting_after: cursor });
    items.push(...(page.items ?? []));
    cursor = page.next_starting_after;
  } while (cursor && items.length < limit);
  const minutes = (Date.now() - Date.parse(job.started_at!)) / 60_000;
  // Enrichment is asynchronous: wait until the list stops growing or time runs out.
  const settled = items.length >= limit || minutes > 10 || (minutes > 3 && items.length > 0 && items.length === job.offset);
  if (!settled) return { job: { ...job, offset: items.length }, found: [], sites: [] };
  const found = items.map((l): Found => ({
    kind: "person", first_name: l.first_name, last_name: l.last_name, title: l.job_title ?? l.payload?.jobTitle, company: l.company_name,
    company_domain: l.company_domain, website: l.website, email: l.email, email_source: "Instantly SuperSearch",
    linkedin_url: l.payload?.linkedIn ?? l.payload?.linkedin ?? l.payload?.linkedin_url, city: l.payload?.location, source: "instantly",
  }));
  return { job: { ...job, offset: items.length, found: found.length, status: "done" }, found, sites: [] };
}

async function stepUrls(job: Job, model: string): Promise<StepResult> {
  const urls = job.input.urls as string[];
  const url = urls[job.offset];
  let found: Found[] = [];
  let error = job.error;
  const spend = { usd: 0 };
  const slug = linkedinIdentifier(url);
  if (slug) found = [{ kind: "person", linkedin_url: url, source: "urls", signal: "Added from a pasted link" }];
  else if (companySlug(url))
    found = [{ kind: "company", company: companySlug(url)!.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), company_linkedin_url: url, source: "urls", signal: "Added from a pasted link" }];
  else if (url && /^https?:\/\//.test(url)) {
    if (!env.anthropicKey) {
      const domain = companyDomain(url);
      if (domain) found = [{ kind: "company", company: domain.split(".")[0], website: url, source: "urls", signal: "Added from a pasted link", signal_url: url }];
    } else {
      try {
        found = (await extractFromPage(url, model, spend)).map((r) => fromExtracted(r, "urls")).filter((f): f is Found => Boolean(f));
      } catch (e) {
        error = `Could not read ${url}: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
  }
  const offset = job.offset + 1;
  return { job: { ...job, ai_usd: (job.ai_usd ?? 0) + spend.usd, offset, error, found: job.found + found.length, status: offset >= urls.length ? "done" : "running" }, found, sites: [] };
}

/** Moves one job forward by one request or one page of results. */
export async function stepJob(job: Job, ctx: { model: string; budgetLeft: number; people: Prospect[] }): Promise<StepResult> {
  if (job.kind === "apollo_match") return stepMatch(job, ctx.people);
  if (job.kind === "apollo_companies" || job.kind === "apollo_people") return stepApollo(job);
  if (job.kind === "instantly") return stepInstantly(job);
  if (job.kind === "urls") return stepUrls(job, ctx.model);
  return stepApify(job, ctx.model, ctx.budgetLeft);
}
