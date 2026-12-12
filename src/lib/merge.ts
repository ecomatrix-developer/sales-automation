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

/** Instantly deletes any text that is not inside a tag, so every line gets its own <div>. */
export const emailHtml = (text: string) =>
  text.split(/\r?\n/).map((line) => `<div>${line.trim() ? line.replace(/&/g, "&amp;").replace(/</g, "&lt;") : "<br />"}</div>`).join("");

export function mergeVars(lead: Lead, campaign: Service, s: Settings): Record<string, string> {
  // A campaign may leave these empty; an email must never go out with a hole in it.
  const oneLiner = campaign.one_liner || campaign.service;
  const opener = campaign.default_hook || "I came across {{company}} and wanted to reach out.";
  const base: Record<string, string> = {
    ...lead.custom,
    first_name: lead.first_name || "there",
    last_name: lead.last_name,
    company: lead.company || "your company",
    city_or_region: lead.city || lead.country,
    sector: lead.sector || campaign.sector_default || GENERIC.sector_default,
    code: lead.building_code || campaign.code_default || GENERIC.code_default,
    service: campaign.service,
    campaign_one_liner: oneLiner,
    proof_line: campaign.proof_line || GENERIC.proof_line,
    booking_link: s.booking_link,
    sender_signature: (campaign as { signature?: string }).signature || s.owner_name,
  };
  base.hook = lead.hook || opener.replace(/\{\{company\}\}/g, base.company);
  return base;
}
