import "server-only";
import { env } from "../env";

async function json<T>(name: string, url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

/* ------------------------------------------------------------------- Apify */

const apifyHeaders = () => {
  if (!env.apifyToken) throw new Error("Apify is not connected. Set APIFY_TOKEN.");
  return { Authorization: `Bearer ${env.apifyToken}`, "Content-Type": "application/json" };
};
const APIFY = "https://api.apify.com/v2";

export type ApifyItem = Record<string, unknown>;

export const apify = {
  /** actor is "owner~name". maxUsd is a hard spending cap enforced by Apify. */
  start: async (actor: string, input: unknown, maxUsd: number) =>
    (await json<{ data: { id: string; defaultDatasetId: string } }>("Apify", `${APIFY}/actors/${actor}/runs?maxTotalChargeUsd=${maxUsd.toFixed(2)}`, {
      method: "POST", headers: apifyHeaders(), body: JSON.stringify(input),
    })).data,
  run: async (runId: string) =>
    (await json<{ data: { status: string; usageTotalUsd?: number; finishedAt?: string | null } }>("Apify", `${APIFY}/actor-runs/${encodeURIComponent(runId)}`, { headers: apifyHeaders() })).data,
  abort: (runId: string) => json("Apify", `${APIFY}/actor-runs/${encodeURIComponent(runId)}/abort`, { method: "POST", headers: apifyHeaders() }),
  items: (datasetId: string, offset: number, limit: number) =>
    json<ApifyItem[]>("Apify", `${APIFY}/datasets/${encodeURIComponent(datasetId)}/items?clean=1&offset=${offset}&limit=${limit}`, { headers: apifyHeaders() }),
};

/** This month's spend on the Apify account, or null if it cannot be read. */
export async function apifyMonth() {
  if (!env.apifyToken) return null;
  try {
    const { data } = await json<{ data: { limits: { maxMonthlyUsageUsd: number }; current: { monthlyUsageUsd: number }; monthlyUsageCycle?: { endAt?: string } } }>(
      "Apify", `${APIFY}/users/me/limits`, { headers: apifyHeaders() });
    return { used: data.current.monthlyUsageUsd, limit: data.limits.maxMonthlyUsageUsd, resets: data.monthlyUsageCycle?.endAt ?? null };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ Apollo */

const APOLLO = "https://api.apollo.io/api/v1";

function apolloCall<T>(path: string, query: Record<string, string | number | string[]> = {}, body?: unknown) {
  if (!env.apolloKey) throw new Error("Apollo is not connected. Set APOLLO_API_KEY.");
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (Array.isArray(v)) v.forEach((x) => q.append(`${k}[]`, x));
    else q.set(k, String(v));
  }
  return json<T>("Apollo", `${APOLLO}${path}?${q}`, {
    method: "POST",
    headers: { "x-api-key": env.apolloKey, "Content-Type": "application/json", accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

export interface ApolloPerson {
  id: string;
  first_name?: string;
  last_name?: string;
  last_name_obfuscated?: string;
  title?: string;
  linkedin_url?: string;
  email?: string;
  email_status?: string;
  city?: string;
  country?: string;
  organization?: ApolloOrg;
}
export interface ApolloOrg {
  id?: string;
  name?: string;
  website_url?: string;
  primary_domain?: string;
  linkedin_url?: string;
  industry?: string;
  estimated_num_employees?: number;
  city?: string;
  country?: string;
  short_description?: string;
}

export const apollo = {
  /** Company details by domain. Allowed on the free plan. */
  org: (domain: string) => json<{ organization?: ApolloOrg }>("Apollo", `${APOLLO}/organizations/enrich?domain=${encodeURIComponent(domain)}`, {
    headers: { "x-api-key": env.apolloKey, accept: "application/json" },
  }),
  people: (query: Record<string, string | number | string[]>) => apolloCall<{ total_entries?: number; people?: ApolloPerson[] }>("/mixed_people/api_search", query),
  companies: (query: Record<string, string | number | string[]>) => apolloCall<{ organizations?: ApolloOrg[]; accounts?: ApolloOrg[] }>("/mixed_companies/search", query),
  /** Up to 10 people per call. Uses credits when an email is found. */
  match: (details: Record<string, string>[]) =>
    apolloCall<{ matches?: (ApolloPerson | null)[] }>("/people/bulk_match", { reveal_personal_emails: "false", reveal_phone_number: "false" }, { details }),
};

let searchAllowed: { value: boolean; at: number } | null = null;
/**
 * Apollo's free plan refuses people search, company search and matching. Asking for one person costs
 * no credits and tells us which plan the key is on; the answer is remembered for an hour.
 */
export async function apolloSearchAllowed() {
  if (!env.apolloKey) return false;
  if (searchAllowed && Date.now() - searchAllowed.at < 3600_000) return searchAllowed.value;
  const value = await apollo.people({ per_page: 1 }).then(() => true, () => false);
  searchAllowed = { value, at: Date.now() };
  return value;
}
