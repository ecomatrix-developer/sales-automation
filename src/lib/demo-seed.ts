import { createHash } from "node:crypto";
import { CAMPAIGN_SEEDS, DEFAULT_PROMPT } from "./seed-data";
import type { LeadRun, Prospect } from "./leadgen/types";
import type { Account, Campaign, Channel, Draft, Enrollment, Lead, Message, Stage } from "./types";

/** Fictional sample data used only in demo mode. */
export function demoData() {
  const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
  const campaigns: Campaign[] = CAMPAIGN_SEEDS.map((c, i) => ({
    ...c,
    id: `camp-${c.code}`, signature: "",
    sender_emails: i < 3 ? ["anup@ecomatrix.example"] : [],
    daily_limit: 20,
    instantly_campaign_id: i < 3 ? `demo-instantly-${c.code}` : null,
    status: i < 2 ? "active" : i === 2 ? "approved" : "draft",
    synced_at: i < 3 ? ago(48) : null,
    created_at: ago(400 - i),
  }));

  const people: [string, string, string, string, string, string, string, number][] = [
    ["Maya", "Chen", "Energy Lead", "Northfield Mechanical", "Vancouver", "Canada", "A", 86],
    ["Daniel", "Okafor", "Mechanical Principal", "Harbourline Engineering", "Toronto", "Canada", "B", 91],
    ["Priya", "Nair", "BIM Manager", "Studio Meridian", "Calgary", "Canada", "C", 78],
    ["Lucas", "Tremblay", "Sustainability Director", "Boreal Consulting", "Montreal", "Canada", "A", 74],
    ["Hannah", "Weiss", "HVAC Design Lead", "Prairie Thermal", "Winnipeg", "Canada", "B", 88],
    ["Marcus", "Reid", "VDC Manager", "Granite Peak Builders", "Seattle", "United States", "E", 72],
    ["Sofia", "Alvarez", "Founder", "PointForm Scanning", "Denver", "United States", "D", 81],
    ["Ethan", "Park", "Design Manager", "Lattice Architects", "Boston", "United States", "C", 69],
    ["Olivia", "Grant", "Technical Services Manager", "Aeroflow Products", "Chicago", "United States", "F", 71],
    ["Noah", "Bergman", "Energy Modeler Lead", "Cedar Performance", "Victoria", "Canada", "A", 77],
    ["Aisha", "Rahman", "Principal", "Greenspan MEP", "Ottawa", "Canada", "B", 83],
    ["Jonas", "Keller", "Preconstruction Manager", "Ironwood Contracting", "Portland", "United States", "E", 64],
    ["Chloe", "Dubois", "BIM Coordinator", "Atelier Nord", "Quebec City", "Canada", "C", 75],
    ["Ravi", "Menon", "Operations Lead", "ScanVista", "Austin", "United States", "D", 79],
  ];
  const leads: Lead[] = people.map(([first, last, title, company, city, country, best, score], i) => {
    const domain = `${company.toLowerCase().replace(/[^a-z]+/g, "")}.example`;
    const slug = `${first}-${last}`.toLowerCase();
    return {
      id: `lead-${i}`,
      first_name: first,
      last_name: last,
      email: `${first.toLowerCase()}@${domain}`,
      email_status: i === 11 ? "risky" : "valid",
      title,
      company,
      company_domain: domain,
      website: `https://${domain}`,
      linkedin_url: `https://www.linkedin.com/in/${slug}`,
      public_identifier: slug,
      provider_id: `demo-provider-${i}`,
      phone: "",
      city,
      country,
      sector: "healthcare and schools",
      building_code: "NECB",
      hook: i % 3 === 0 ? "" : `I saw ${company} is working on a new school and long-term care project in ${city}.`,
      score,
      score_reason: "Sample score for demonstration.",
      best_campaign: best,
      source: i % 3 === 0 ? "upload" : i % 3 === 1 ? "generated" : "manual",
      search_id: null,
      bucket: 3,
      owner_id: null,
      notes: "", follow_up_at: null, follow_up_note: "",
      custom: {},
      created_at: ago(200 - i * 5),
      updated_at: ago(20),
    };
  });

  const stages: Stage[] = ["ready", "ready", "started", "contacted", "contacted", "positive", "positive", "neutral", "negative", "out_of_office", "meeting", "dnd"];
  const linkedinStages: Stage[] = ["ready", "ready", "started", "request_sent", "accepted", "declined", "message_sent", "followup_sent", "positive", "neutral", "negative", "out_of_office", "meeting", "dnd"];
  const noMessageYet: Stage[] = ["ready", "started", "request_sent", "accepted", "declined"];
  const enrollments: Enrollment[] = [];
  (["email", "linkedin"] as Channel[]).forEach((channel) => {
    const columns = channel === "linkedin" ? linkedinStages : stages;
    columns.forEach((_, i) => {
      const stage = columns[(i + (channel === "linkedin" ? 5 : 0)) % columns.length];
      enrollments.push({
        id: `enr-${channel}-${i}`,
        lead_id: `lead-${i}`,
        channel,
        campaign_id: channel === "email" ? `camp-${leads[i].best_campaign}` : null,
        stage,
        state: ["ready", "started", "contacted", "request_sent", "accepted", "message_sent", "followup_sent"].includes(stage) ? "active" : "stopped",
        step: ["ready", "started"].includes(stage) ? 0 : stage === "message_sent" ? 2 : stage === "followup_sent" ? 3 : 1,
        next_action_at: null,
        account_id: channel === "linkedin" ? "acc-li-1" : "acc-em-1",
        external_id: null,
        chat_id: channel === "linkedin" ? `demo-chat-${i}` : null,
        connection_status: channel === "email" || ["ready", "started"].includes(stage) ? "none" : stage === "request_sent" ? "pending" : stage === "declined" ? "declined" : "accepted",
        retries: 0,
        last_error: null,
        last_activity_at: ago(i * 3 + 1),
        created_at: ago(100),
      });
    });
  });

  const messages: Message[] = [];
  const drafts: Draft[] = [];
  enrollments.forEach((e) => {
    if (noMessageYet.includes(e.stage)) return;
    const lead = leads.find((l) => l.id === e.lead_id)!;
    messages.push({
      id: `msg-out-${e.id}`, lead_id: lead.id, channel: e.channel, direction: "outbound",
      subject: e.channel === "email" ? `Energy modeling capacity for ${lead.company}` : "",
      body: `Hi ${lead.first_name}, would extra capacity be useful at ${lead.company} in the next few months?`,
      external_id: null, thread_ref: `thread-${e.id}`, account_ref: null, author: "sequence", created_at: ago(72),
    });
    const reply: Partial<Record<Stage, [string, Draft["label"], Draft["sentiment"]]>> = {
      positive: ["This is timely. We have two projects starting in January. How would a pilot work?", "question", "positive"],
      neutral: ["Not a priority this quarter, maybe check back in spring.", "not_now", "neutral"],
      negative: ["Thanks, but we keep this in house.", "not_interested", "negative"],
      out_of_office: ["I am out of the office until January 5.", "out_of_office", "neutral"],
      meeting: ["Booked a slot for Thursday. Talk then.", "interested", "positive"],
    };
    const r = reply[e.stage];
    if (!r) return;
    messages.push({
      id: `msg-in-${e.id}`, lead_id: lead.id, channel: e.channel, direction: "inbound",
      subject: e.channel === "email" ? "Re: Energy modeling capacity" : "", body: r[0],
      external_id: `demo-in-${e.id}`, thread_ref: `thread-${e.id}`, account_ref: null, author: "lead", created_at: ago(5),
    });
    if (e.stage === "positive" || e.stage === "neutral") {
      drafts.push({
        id: `draft-${e.id}`, lead_id: lead.id, channel: e.channel, message_id: `msg-in-${e.id}`,
        label: r[1], sentiment: r[2], reasoning: "Sample draft shown in demo mode.",
        subject: e.channel === "email" ? "Re: Energy modeling capacity" : "",
        body: e.stage === "positive"
          ? `Hi ${lead.first_name},\n\nGood timing. A pilot is simple: pick one live project and we model it at a reduced paid rate, then your team checks it against your own QA list.\n\nWould a 20-minute call next week work to scope it?`
          : `Hi ${lead.first_name},\n\nUnderstood. I'll check back in the spring. If anything gets tight on time before then, just reply here.`,
        // The first draft is reachable at /approve/demo-approval, to preview the owner's email approval screen.
        status: "pending", warnings: [], history: [],
        token_hash: drafts.length ? null : createHash("sha256").update("demo-approval").digest("hex"),
        token_expires_at: drafts.length ? null : new Date(Date.now() + 7 * 86400_000).toISOString(),
        decided_by: null, sent_at: null, error: null, created_at: ago(4),
      });
    }
  });

  const accounts: Account[] = [
    { id: "acc-em-1", channel: "email", external_id: "anup@ecomatrix.example", name: "Anup Rathi", status: "ok", enabled: true, daily_cap: 20, cap_date: null, invites_today: 0, messages_today: 6, next_send_after: null, created_at: ago(300) },
    { id: "acc-li-1", channel: "linkedin", external_id: "demo-unipile-1", name: "Anup Rathi (LinkedIn)", status: "ok", enabled: true, daily_cap: 11, cap_date: new Date().toISOString().slice(0, 10), invites_today: 4, messages_today: 2, next_send_after: null, created_at: ago(300) },
  ];

  return {
    campaigns,
    leads,
    enrollments,
    messages,
    drafts,
    accounts,
    settings: [{ id: "main", data: { booking_link: "https://cal.example/anup", linkedin_sequence_approved: true }, created_at: ago(500) }],
    prompt_versions: [{ id: "pv-1", version: 1, content: DEFAULT_PROMPT, note: "Initial prompt", active: true, created_by: "system", created_at: ago(500) }],
    knowledge_docs: [{ id: "kd-1", name: "Services overview", content: "Energy modeling (IES-VE, ASHRAE 90.1, NECB, Step Code), HVAC loads and geothermal sizing, BIM production, Scan-to-BIM, VDC support, Revit families, CFD analysis.", enabled: true, created_at: ago(500) }],
    suppression: [{ id: "sup-1", kind: "domain", value: "existingclient.example", reason: "client", created_at: ago(500) }],
    activity: [
      { id: "act-1", actor: "system", action: "reply.drafted", entity: "lead", entity_id: "lead-5", detail: "Draft waiting for approval", created_at: ago(4) },
      { id: "act-2", actor: "Demo user", action: "automation.started", entity: "campaign", entity_id: "camp-A", detail: "3 leads", created_at: ago(26) },
    ],
    ...demoSearch(ago),
    webhook_events: [],
    profiles: [],
  };
}

/** One finished search, so the results screen can be explored straight away. */
function demoSearch(ago: (hours: number) => string): { lead_runs: LeadRun[]; prospects: Prospect[] } {
  const run: LeadRun = {
    id: "run-demo", name: "Mechanical consultants and BIM firms (sample)", status: "done", phase: "done", jobs: [], focus_ids: null, notes: [], locked_until: null,
    created_by: "Demo user", created_at: ago(20), updated_at: ago(20),
    config: {
      services: ["A", "B", "C"], sources: ["linkedin_posts", "google_maps"], countries: ["Canada", "United States"], regions: [], keywords: [], titles: [], urls: [],
      limit: 50, expand_companies: true, contacts_per_company: 3, find_emails: true, verify_emails: true, include_commenters: false, budget_usd: 5,
    },
  };
  const row = (id: string, p: Partial<Prospect>): Prospect => ({
    id, run_id: run.id, kind: "person", dedupe_key: id, parent_id: null, first_name: "", last_name: "", title: "", company: "", company_domain: "", website: "",
    company_linkedin_url: null, linkedin_url: null, public_identifier: null, email: null, email_status: "unknown", email_source: "", phone: "", city: "",
    country: "Canada", industry: "", employees: null, about: "", source: "google_maps", signal: "", signal_url: "", external_ref: null, score: null, tier: null,
    service: null, reason: "", hook: "", flags: [], tried: [], status: "new", dismiss_reason: "", lead_id: null, created_at: ago(20), ...p,
  });
  const company = (id: string, name: string, p: Partial<Prospect>) =>
    row(id, { kind: "company", company: name, company_domain: `${name.toLowerCase().replace(/[^a-z]+/g, "")}.example`, website: `https://${name.toLowerCase().replace(/[^a-z]+/g, "")}.example`, ...p });
  const person = (id: string, parent: Prospect, first: string, last: string, title: string, p: Partial<Prospect>) =>
    row(id, {
      parent_id: parent.id, first_name: first, last_name: last, title, company: parent.company, company_domain: parent.company_domain, website: parent.website,
      city: parent.city, country: parent.country, signal: parent.signal, service: parent.service, source: "company_employees",
      public_identifier: `${first}-${last}-sample`.toLowerCase(), linkedin_url: `https://www.linkedin.com/in/${`${first}-${last}-sample`.toLowerCase()}`, ...p,
    });

  const a = company("p-c1", "Summit Envelope Engineering", { city: "Toronto", industry: "Mechanical engineering consultant", employees: 38, score: 88, tier: "hot", service: "A", reason: "NECB and Toronto Green Standard work, and a current energy modeler vacancy.", signal: "Hiring an energy modeler", hook: "I saw Summit Envelope is hiring an energy modeler." });
  const b = company("p-c2", "Riverstone Geothermal", { city: "Guelph", industry: "Geothermal design engineering", employees: 16, score: 82, tier: "hot", service: "B", reason: "Ground-source design for schools.", signal: "Announced a school geothermal retrofit" });
  const c = company("p-c3", "Fieldstone Architects", { city: "Vancouver", industry: "Architecture firm", employees: 54, score: 64, tier: "warm", service: "C", reason: "Revit based healthcare work; no sign of a capacity gap yet." });
  const x = company("p-c4", "OffshoreDraft BIM Services", { city: "Toronto", industry: "BIM outsourcing", score: 0, tier: "reject", reason: "Looks like a competitor or excluded type (“bim outsourcing”)" });

  return {
    lead_runs: [run],
    prospects: [
      a,
      person("p-1", a, "Elena", "Marsh", "Director of Sustainability", { score: 91, tier: "hot", reason: "Owns energy modeling at a firm that is hiring for it.", hook: "I saw Summit Envelope is hiring an energy modeler.", email: "elena.marsh@summitenvelopeengineering.example", email_status: "valid", email_source: "demo lookup" }),
      person("p-2", a, "Kofi", "Boateng", "Mechanical Principal", { score: 79, tier: "hot", reason: "Principal at a strong-fit firm.", email: "kofi.boateng@summitenvelopeengineering.example", email_status: "risky", email_source: "demo lookup", flags: ["catch-all domain"] }),
      b,
      person("p-3", b, "Marta", "Kowalski", "Geothermal Designer", { score: 84, tier: "hot", reason: "Designs the systems our load models size.", email: "marta.kowalski@riverstonegeothermal.example", email_status: "valid", email_source: "demo lookup" }),
      c,
      person("p-4", c, "Julian", "Osei", "BIM Manager", { score: 66, tier: "warm", reason: "Right role; capacity need unknown.", flags: ["no email found"] }),
      x,
    ],
  };
}
