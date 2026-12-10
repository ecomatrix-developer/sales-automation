import type { Campaign, Lead, Settings } from "./types";

type Service = Pick<Campaign, "service" | "one_liner" | "default_hook" | "sector_default" | "code_default" | "proof_line">;

const GENERIC: Service = {
  service: "engineering and BIM production",
  one_liner: "energy modeling, HVAC loads and BIM production",
  default_hook: "I came across {{company}}'s work and wanted to reach out.",
  sector_default: "building projects",
  code_default: "your project standards",
  proof_line: "our team supports consultants, architects and contractors with energy models, load models and Revit production.",
};

/** The service wording for a person on LinkedIn: the campaign that matches their fit, if any. */
export const serviceFor = (lead: Pick<Lead, "best_campaign">, campaigns: Campaign[]): Service =>
  campaigns.find((c) => c.code === lead.best_campaign) ?? GENERIC;

export function mergeVars(lead: Lead, campaign: Service, s: Settings): Record<string, string> {
  const base: Record<string, string> = {
    ...lead.custom,
    first_name: lead.first_name || "there",
    last_name: lead.last_name,
    company: lead.company || "your company",
    city_or_region: lead.city || lead.country,
    sector: lead.sector || campaign.sector_default,
    code: lead.building_code || campaign.code_default,
    service: campaign.service,
    campaign_one_liner: campaign.one_liner,
    proof_line: campaign.proof_line,
    booking_link: s.booking_link,
    sender_signature: [s.signature, s.postal_address].filter(Boolean).join("\n"),
  };
  base.hook = lead.hook || campaign.default_hook.replace(/\{\{company\}\}/g, base.company);
  return base;
}
