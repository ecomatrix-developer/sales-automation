import { companyDomainFromEmail, linkedinIdentifier, normDomain, normEmail } from "../core";
import type { Prospect } from "./types";

/** asked: the profile link we sent to be read, used to match the answer back to its person. */
export type Found = Partial<Prospect> & { kind: Prospect["kind"]; asked?: string };

const text = (v: unknown, max = 500) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max) : "");

export const companySlug = (url?: string | null) => {
  const m = (url ?? "").match(/linkedin\.com\/(?:company|school|showcase)\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
};

export const companyKey = (name: string) =>
  name.toLowerCase().replace(/\b(inc|incorporated|ltd|limited|llc|llp|corp|corporation|co|pvt|ulc|pllc)\b\.?/g, "").replace(/[^a-z0-9]/g, "");

const COUNTRY: Record<string, string> = {
  ca: "Canada", can: "Canada", canada: "Canada", us: "United States", usa: "United States", "united states": "United States",
  "united states of america": "United States", in: "India", india: "India", gb: "United Kingdom", uk: "United Kingdom", au: "Australia", sg: "Singapore", ae: "United Arab Emirates",
};
const REGIONS_CA = /\b(ontario|british columbia|alberta|quebec|québec|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|prince edward island|toronto|vancouver|calgary|montreal|ottawa|edmonton|winnipeg)\b/i;
const REGIONS_US = /\b(new york|california|texas|massachusetts|washington|illinois|florida|colorado|oregon|boston|seattle|chicago|denver|houston|atlanta)\b/i;

export function normCountry(value: unknown, location = ""): string {
  const v = text(value).toLowerCase();
  if (v) return COUNTRY[v] ?? text(value);
  const last = location.split(",").pop()?.trim().toLowerCase() ?? "";
  if (COUNTRY[last] && last.length > 2) return COUNTRY[last];
  return REGIONS_CA.test(location) ? "Canada" : REGIONS_US.test(location) ? "United States" : "";
}

/** Directory, social and mail sites are never a company's own domain. */
const NOT_A_COMPANY = /(^|\.)(linkedin|facebook|instagram|twitter|x|youtube|google|yelp|yellowpages|indeed|glassdoor|wikipedia|medium|reddit|tiktok|merx|bcbid|canadabuys)\.(com|ca|org|io)$/;
export const companyDomain = (url: unknown) => {
  const d = normDomain(text(url));
  return !d || NOT_A_COMPANY.test(d) ? "" : d;
};

export function dedupeKey(p: Partial<Prospect>): string {
  if (p.kind === "company")
    return `c:${p.company_domain || companySlug(p.company_linkedin_url) || `${companyKey(p.company ?? "")}|${(p.country ?? "").toLowerCase()}`}`;
  return `p:${p.public_identifier || p.email || p.external_ref || `${(p.first_name ?? "").toLowerCase()} ${(p.last_name ?? "").toLowerCase()}|${companyKey(p.company ?? "")}`}`;
}

/** Turns whatever a provider returned into a clean prospect, or null if there is nothing to identify. */
export function clean(f: Found): Omit<Prospect, "id" | "run_id" | "created_at"> | null {
  const email = normEmail(f.email);
  const public_identifier = linkedinIdentifier(f.linkedin_url);
  const slug = companySlug(f.company_linkedin_url);
  const website = text(f.website);
  const p: Omit<Prospect, "id" | "run_id" | "created_at" | "dedupe_key"> = {
    kind: f.kind,
    parent_id: f.parent_id ?? null,
    first_name: text(f.first_name, 80),
    last_name: text(f.last_name, 80),
    title: text(f.title, 200),
    company: text(f.company, 200),
    company_domain: companyDomain(f.company_domain || website) || companyDomainFromEmail(email),
    website: companyDomain(website) ? website : "",
    company_linkedin_url: slug ? `https://www.linkedin.com/company/${slug}` : null,
    linkedin_url: public_identifier ? `https://www.linkedin.com/in/${public_identifier}` : null,
    public_identifier,
    email,
    email_status: f.email_status ?? "unknown",
    email_source: email ? text(f.email_source, 60) : "",
    phone: text(f.phone, 40),
    city: text(f.city, 100),
    country: normCountry(f.country, f.city ?? ""),
    industry: text(f.industry, 150),
    employees: typeof f.employees === "number" && f.employees > 0 ? Math.round(f.employees) : null,
    about: text(f.about, 1500),
    source: f.source ?? "urls",
    signal: text(f.signal, 600),
    signal_url: /^https?:\/\//.test(f.signal_url ?? "") ? f.signal_url! : "",
    external_ref: f.external_ref ?? null,
    score: null,
    tier: null,
    service: null,
    reason: "",
    hook: "",
    flags: [],
    tried: [],
    status: "new",
    dismiss_reason: "",
    lead_id: null,
  };
  if (p.kind === "company" ? !p.company : !(p.public_identifier || p.email || p.external_ref || (p.first_name && p.company))) return null;
  return { ...p, dedupe_key: dedupeKey(p) };
}

export const splitName = (full: string) => {
  const [first = "", ...rest] = full.replace(/,.*$/, "").replace(/\b(P\.?Eng|PE|PhD|LEED AP|CPHD|BEMP|CEM|MBA)\b.*$/i, "").trim().split(/\s+/);
  return { first_name: first, last_name: rest.join(" ") };
};
