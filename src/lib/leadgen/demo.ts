/** Fictional search results so the whole pipeline can be tried with no keys and no cost. */
import { companyKey, type Found } from "./normalize";
import type { StepResult } from "./sources";
import type { Job, Prospect, SourceId } from "./types";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const domain = (company: string) => `${companyKey(company)}.example`;

const COMPANIES = [
  { company: "Tamarack Building Science", city: "Toronto", industry: "Mechanical engineering consultant", employees: 42, about: "Energy modeling, NECB and Toronto Green Standard compliance, LEED consulting for multifamily projects.", signal: "Hiring an energy modeler this month" },
  { company: "Ironwood Geoexchange", city: "Guelph", industry: "Geothermal design engineering", employees: 18, about: "Ground source heat pump and district geothermal design for schools and long-term care.", signal: "Announced a geothermal retrofit for a school board" },
  { company: "Cedar & Stone Architects", city: "Vancouver", industry: "Architecture firm", employees: 65, about: "Healthcare and education architecture. Revit based BIM production with BC Step Code projects.", signal: "Posted a BIM coordinator job opening" },
  { company: "Northline Reality Capture", city: "Calgary", industry: "3D laser scanning company", employees: 14, about: "Laser scanning, point cloud processing and as-built documentation for retrofits.", signal: "Shared a laser scanning project on LinkedIn" },
  { company: "Harbour Mechanical Contractors", city: "Boston", industry: "Mechanical contractor", employees: 120, about: "Design-build mechanical contractor with an in-house VDC team, clash detection and prefabrication.", signal: "Hiring a VDC coordinator" },
  { company: "Lakeshore Air Products", city: "Mississauga", industry: "HVAC equipment manufacturer", employees: 210, about: "Louvres and dampers specified by architects and engineers. CAD downloads, no Revit families yet.", signal: "Launched a new product line" },
  { company: "Pixel Draft Outsourcing", city: "Toronto", industry: "BIM outsourcing", employees: 30, about: "Offshore BIM and CAD outsourcing services.", signal: "Advertising BIM outsourcing" },
  { company: "Two Pines Drafting", city: "Kelowna", industry: "Drafting", employees: 3, about: "Small drafting studio.", signal: "" },
];

const PEOPLE = [
  ["Marisol", "Vega"], ["Devon", "Achebe"], ["Hanna", "Lindgren"], ["Ravi", "Menon"], ["Colette", "Dubois"], ["Tobias", "Reinholt"],
  ["Yasmin", "Karimi"], ["Lucas", "Ferreira"], ["Mei", "Tanaka"], ["Grant", "Holloway"], ["Anika", "Sorensen"], ["Omar", "Siddiqui"],
  ["Rosa", "Imbert"], ["Callum", "Reyes"], ["Divya", "Raman"], ["Felix", "Baumann"], ["Noor", "Ahmadi"], ["Silas", "Brandt"],
];
const TITLES: Record<string, string> = {
  "Tamarack Building Science": "Director of Sustainability",
  "Ironwood Geoexchange": "Geothermal Designer",
  "Cedar & Stone Architects": "BIM Manager",
  "Northline Reality Capture": "Operations Manager",
  "Harbour Mechanical Contractors": "VDC Manager",
  "Lakeshore Air Products": "Technical Services Manager",
};

const countryOf = (city: string) => (city === "Boston" ? "United States" : "Canada");

const asCompany = (c: (typeof COMPANIES)[number], source: SourceId): Found => ({
  kind: "company", ...c, country: countryOf(c.city), website: `https://${domain(c.company)}`,
  company_linkedin_url: `https://www.linkedin.com/company/${slug(c.company)}-demo`, source,
  signal_url: `https://${domain(c.company)}/news`,
});

function asPerson(i: number, company: string, title: string, source: Prospect["source"], city = "Toronto"): Found {
  const [first_name, last_name] = PEOPLE[i % PEOPLE.length];
  return {
    kind: "person", first_name, last_name, title, company, company_domain: domain(company), website: `https://${domain(company)}`,
    linkedin_url: `https://www.linkedin.com/in/${slug(`${first_name} ${last_name}`)}-demo`, city, country: countryOf(city), source,
  };
}

export function demoStep(job: Job, companies: Prospect[], people: Prospect[]): StepResult {
  const done = (found: Found[], sites: StepResult["sites"] = []): StepResult => ({ job: { ...job, status: "done", found: found.length + sites.length }, found, sites });
  // One visible "running" tick before results arrive.
  if (job.status === "pending") return { job: { ...job, status: "running", started_at: new Date().toISOString() }, found: [], sites: [] };

  if (job.phase === "discover") {
    const source = (job.kind === "profile_email" ? "urls" : job.kind) as SourceId;
    if (source === "linkedin_posts")
      return done([
        { ...asPerson(14, "Ironwood Geoexchange", "Principal Engineer", source, "Guelph"), signal: "Posted on LinkedIn: “Looking for extra hands on ground loop and load modeling for two school retrofits.”" },
        { ...asPerson(15, "Cedar & Stone Architects", "Design Manager", source, "Vancouver"), signal: "Posted on LinkedIn: “Our Revit team is stretched across three healthcare deadlines.”" },
        asCompany(COMPANIES[0], source),
        { ...asPerson(16, "Bright Futures Training Institute", "Student", source), signal: "Commented on a BIM post" },
      ]);
    if (source === "linkedin_people" || source === "apollo_people" || source === "instantly")
      return done(COMPANIES.slice(0, 6).map((c, i) => asPerson(i + 6, c.company, TITLES[c.company], source, c.city)));
    if (source === "urls")
      return done((job.input.urls as string[] | undefined ?? []).map((_, i) => asPerson(i + 10, "Cedar & Stone Architects", "BIM Coordinator", "urls", "Vancouver")));
    return done(COMPANIES.map((c) => asCompany(c, source)));
  }

  if (job.phase === "expand") {
    const found = companies
      .filter((c) => c.tier === "hot" || c.tier === "warm")
      .flatMap((c, i) => [
        asPerson(i * 2, c.company, TITLES[c.company] ?? "Principal", "company_employees", c.city || "Toronto"),
        asPerson(i * 2 + 1, c.company, "Senior Mechanical Engineer", "company_employees", c.city || "Toronto"),
      ]);
    return done(found);
  }

  // Enrichment: most people get a work email, some stay LinkedIn only.
  return done(
    people.flatMap((p, i) =>
      p.email || i % 4 === 3 || !p.company_domain
        ? []
        : [{ ...p, id: p.id, email: `${p.first_name}.${p.last_name}@${p.company_domain}`.toLowerCase(), email_source: "demo lookup" }],
    ),
  );
}
