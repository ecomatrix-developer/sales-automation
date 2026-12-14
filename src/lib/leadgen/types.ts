/** Lead generation types and the source catalogue. Safe to import in client components. */

export interface IcpProfile {
  code: string;
  name: string;
  enabled: boolean;
  /** Used to search for companies (Maps, LinkedIn, Apollo). */
  company_types: string[];
  /** Buying roles to look for inside a company. */
  titles: string[];
  /** Words on a website or profile that show fit. */
  keywords: string[];
  /** Searched in LinkedIn posts. */
  post_keywords: string[];
  /** Searched on the web: blogs, news, job posts, award notices. */
  web_queries: string[];
}

export interface IcpConfig {
  countries: string[];
  exclude_titles: string[];
  exclude_keywords: string[];
  min_employees: number;
  /** Score at or above: email and LinkedIn. */
  hot: number;
  /** Score at or above: LinkedIn only. Below it the prospect is parked. */
  warm: number;
  rules: string;
  profiles: IcpProfile[];
}

export type SourceId =
  | "linkedin_posts"
  | "linkedin_companies"
  | "linkedin_people"
  | "google_maps"
  | "web_search"
  | "apollo_companies"
  | "apollo_people"
  | "instantly"
  | "urls";

export interface SourceInfo {
  id: SourceId;
  label: string;
  finds: string;
  needs: "apify" | "apollo" | "instantly" | "none";
  cost: string;
}

export const SOURCES: SourceInfo[] = [
  { id: "linkedin_posts", label: "LinkedIn posts", finds: "People and firms posting about your services, and optionally their commenters", needs: "apify", cost: "about $2 per 1,000 posts" },
  { id: "linkedin_companies", label: "LinkedIn companies", finds: "Firms by type and country, with website and size", needs: "apify", cost: "from $1 per 1,000" },
  { id: "linkedin_people", label: "LinkedIn people", finds: "Decision makers by job title and location", needs: "apify", cost: "about $4 per 1,000 profiles" },
  { id: "google_maps", label: "Google Maps firms", finds: "Local engineering, architecture, scanning and contractor firms", needs: "apify", cost: "about $1.50 per 1,000 places" },
  { id: "web_search", label: "Blogs, news, hiring and tenders", finds: "Web results read by AI to pull out firms and people with a buying signal", needs: "apify", cost: "about $2 per 1,000 result pages, plus AI" },
  { id: "apollo_companies", label: "Apollo companies", finds: "Company database by keyword, location and size", needs: "apollo", cost: "1 Apollo credit per page" },
  { id: "apollo_people", label: "Apollo people", finds: "Contact database by title and location", needs: "apollo", cost: "search is free; emails use credits" },
  { id: "instantly", label: "Instantly SuperSearch", finds: "Contacts with work emails", needs: "instantly", cost: "Instantly Credits, about 1.5 per email" },
  { id: "urls", label: "Paste links", finds: "LinkedIn profiles, company pages, websites or articles you spotted yourself", needs: "none", cost: "AI only" },
];

export interface RunConfig {
  services: string[];
  sources: SourceId[];
  countries: string[];
  /** Cities, provinces or states, for Maps and location filters. */
  regions: string[];
  keywords: string[];
  titles: string[];
  urls: string[];
  /** Target results per source. */
  limit: number;
  expand_companies: boolean;
  contacts_per_company: number;
  find_emails: boolean;
  verify_emails: boolean;
  include_commenters: boolean;
  budget_usd: number;
}

export type RunPhase = "discover" | "qualify" | "expand" | "qualify_people" | "enrich" | "verify" | "done";

export const PHASES: { id: RunPhase; label: string }[] = [
  { id: "discover", label: "Searching" },
  { id: "qualify", label: "Scoring fit" },
  { id: "expand", label: "Finding decision makers" },
  { id: "qualify_people", label: "Scoring people" },
  { id: "enrich", label: "Finding emails and profiles" },
  { id: "verify", label: "Verifying emails" },
  { id: "done", label: "Ready to review" },
];

export type JobKind = SourceId | "company_employees" | "profile_email" | "website_contacts" | "apollo_match" | "ai_scoring";

export interface Job {
  id: string;
  phase: RunPhase;
  kind: JobKind;
  label: string;
  input: Record<string, unknown>;
  status: "pending" | "running" | "done" | "failed";
  run_id?: string;
  dataset_id?: string;
  offset: number;
  found: number;
  max_usd?: number;
  /** What Apify actually charged, and whether that figure has settled. */
  cost_usd?: number;
  cost_final?: boolean;
  /** Claude tokens used by this step, in US dollars. */
  ai_usd?: number;
  started_at?: string;
  error?: string;
}

export interface LeadRun {
  id: string;
  name: string;
  config: RunConfig;
  status: "running" | "done" | "failed" | "cancelled";
  phase: RunPhase;
  jobs: Job[];
  /** Set when "find contacts" or "find emails" is run for chosen rows only. */
  focus_ids: string[] | null;
  notes: string[];
  locked_until: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type Tier = "hot" | "warm" | "park" | "reject";

export const TIERS: Record<Tier, { label: string; hint: string }> = {
  hot: { label: "Strong fit", hint: "Email and LinkedIn" },
  warm: { label: "Possible fit", hint: "LinkedIn only" },
  park: { label: "Weak fit", hint: "Park for later" },
  reject: { label: "Not a fit", hint: "Excluded" },
};

export interface Prospect {
  id: string;
  run_id: string;
  kind: "company" | "person";
  dedupe_key: string;
  parent_id: string | null;
  first_name: string;
  last_name: string;
  title: string;
  company: string;
  company_domain: string;
  website: string;
  company_linkedin_url: string | null;
  linkedin_url: string | null;
  public_identifier: string | null;
  email: string | null;
  email_status: "valid" | "risky" | "invalid" | "unknown";
  email_source: string;
  phone: string;
  city: string;
  country: string;
  industry: string;
  employees: number | null;
  about: string;
  source: SourceId | "company_employees";
  /** Why they surfaced: the post, article or listing. */
  signal: string;
  signal_url: string;
  /** Provider id, used to look the person up again. */
  external_ref: string | null;
  score: number | null;
  tier: Tier | null;
  service: string | null;
  reason: string;
  hook: string;
  flags: string[];
  /** Enrichment methods already attempted, so credits are not spent twice. */
  tried: string[];
  status: "new" | "added" | "dismissed";
  dismiss_reason: string;
  lead_id: string | null;
  created_at: string;
}

export const DISMISS_REASONS = ["wrong type", "too small", "competitor", "wrong country", "already known", "wrong role", "bad timing", "other"];
