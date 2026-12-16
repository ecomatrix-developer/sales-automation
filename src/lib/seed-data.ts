import { DEFAULT_ICP } from "./leadgen/icp";
import type { Campaign, LinkedinSequence, Settings } from "./types";

/** Copy taken from "Ecomatrix Outreach Sequences" (9 Dec 2026). Editable in the app after first run. */

export const DEFAULT_SIGNATURE = `Anup Rathi
Architect, MS, BEMP, CMVP, CPHD
Founder & CEO, Ecomatrix Engineering
C: +1 (204) 894 0387 · ecomatrix.io
If this isn't relevant, reply "no thanks" and I won't write again.`;

/** One LinkedIn sequence for everyone; the merge fields adapt it to each person's service. */
export const DEFAULT_LINKEDIN_SEQUENCE: LinkedinSequence = {
  note: "Hi {{first_name}}, I lead Ecomatrix Engineering (energy modeling, HVAC loads and BIM for North American firms). I follow {{company}}'s work and would be glad to connect. Anup",
  messages: [
    {
      day: 0,
      body: "Thanks for connecting, {{first_name}}. {{hook}}\n\nQuick context on us: Ecomatrix Engineering works as an extension of design teams in Canada and the US, for {{campaign_one_liner}}. I lived and worked in Canada for many years before setting up our team in India.\n\nIf extra capacity on {{service}} would ever help {{company}}, I'd be happy to share how we work. No pressure either way.",
    },
    { day: 7, body: "Hi {{first_name}}, {{proof_line}} Happy to send a sample if useful." },
  ],
};

export const DEFAULT_SETTINGS: Settings = {
  sending_paused: true,
  linkedin_mode: "automated",
  email_daily_limit: 20,
  linkedin_cap_min: 3,
  linkedin_cap_max: 8,
  linkedin_send_note: false,
  campaign_times: {},
  track_opens: true,
  track_clicks: true,
  instantly_cleanup: true,
  cleanup_after_days: 3,
  linkedin_first_message_hours: 2,
  linkedin_messages_per_day: 15,
  linkedin_gap_min: 20,
  linkedin_gap_max: 45,
  linkedin_warmup: false,
  linkedin_auto_stop: false,
  window_start: "09:00",
  window_end: "17:00",
  send_days: [1, 2, 3, 4, 5],
  timezone: "Asia/Kolkata",
  owner_name: "Anup Rathi",
  owner_email: "",
  alert_all_replies: true,
  draft_for_inbound: false,
  managers_can_approve: false,
  booking_link: "",
  postal_address: "",
  signature: DEFAULT_SIGNATURE,
  bounce_threshold: 2,
  max_per_company_week: 2,
  nurture_days: 60,
  email_after_linkedin_days: 3,
  ai_model: "claude-opus-5-5",
  icp: DEFAULT_ICP,
  linkedin_sequence: DEFAULT_LINKEDIN_SEQUENCE,
  linkedin_sequence_approved: false,
};

export const DEFAULT_PROMPT = `You draft replies for Anup Rathi, founder of Ecomatrix Engineering, a building-performance engineering firm (energy modeling, HVAC loads and geothermal, BIM production, Scan-to-BIM, VDC support, Revit families, CFD) working as an extension of design teams in Canada and the US.

Your drafts are reviewed and sent by a person. Write them so they can be sent as they are.

How to write
- Plain, direct and warm, the way an engineer writes to another engineer. No hype, no exclamation marks, no emojis.
- Answer what was actually asked before anything else.
- Email: 50-120 words, greeting with first name, no signature (it is added automatically). LinkedIn: 2-4 short sentences, no signature.
- One clear next step. When the person shows interest, offer a short call with the booking link if one is provided; otherwise ask for two times that suit them.

Never
- Never name clients or their projects.
- Never quote prices. You may mention "a small paid pilot at a reduced rate".
- Never say "in-house CFD team"; CFD work is led by our external senior CFD specialist.
- Never claim past contractor or manufacturer client projects.
- Never offer free work.
- Never invent facts, numbers, capabilities or availability. If the answer is not in the knowledge provided, say Anup will confirm.
- Never write "ECO Matrix Solutions". Use "Ecomatrix Engineering" first, then "Ecomatrix".`;

const seq = (steps: [number, string][]) => steps.map(([day, body]) => ({ day, subject: "", body: `Hi {{first_name}},\n\n${body}\n\n{{sender_signature}}` }));

type Seed = Omit<Campaign, "id" | "created_at" | "instantly_campaign_id" | "status" | "synced_at" | "sender_emails" | "daily_limit" | "signature">;

export const CAMPAIGN_SEEDS: Seed[] = [
  {
    code: "A",
    name: "Energy modeling support",
    tracking_name: "EM_Consultants_CA-US_v1",
    audience: "Mechanical/MEP and sustainability consultants with in-house modelers",
    service: "energy modeling",
    one_liner: "energy modeling support (IES-VE, ASHRAE 90.1, NECB and Step Code)",
    default_hook: "I came across {{company}}'s building performance work and wanted to reach out.",
    sector_default: "healthcare and school projects",
    code_default: "NECB, Step Code and ASHRAE 90.1",
    subjects: ["Energy modeling capacity for {{company}}", "Extra hands for your energy models"],
    steps: seq([
      [0, `{{hook}}\n\nWhen several projects land at once, senior modelers often end up doing geometry, baselines and system inputs instead of the analysis clients pay for.\n\nI'm Anup Rathi, founder of Ecomatrix Engineering. We work as an extension of in-house energy teams in Canada and the US: IES-VE production modeling, ASHRAE 90.1 Appendix G, NECB and Step Code runs, and ECM studies, built to your QA standards and handed back clean.\n\nWould extra modeling capacity be useful at {{company}} in the next few months?`],
      [4, `To give you an idea of the work: we've built space-by-space models with over 1,500 rooms, using actual lighting, occupancy and equipment loads, and reused the same model from loads through to the energy model. Our team works on schools, hospitals, multifamily and long-term care, mostly to {{code}}.\n\nHappy to send a sample deliverable if that helps.`],
      [10, `An easy way to test us: pick one live project, and we'll do the baseline or proposed model at a reduced pilot rate. Your team reviews it against your own QA checklist, and you decide from there.\n\nIf that's worth a 20-minute call, here's my calendar: {{booking_link}}`],
      [21, `I'll close the loop here. If modeling capacity isn't a need right now, no problem.\n\nIf someone else at {{company}} looks after energy modeling or subconsultants, I'd be grateful for a name.`],
    ]),
    proof_line: "we've built space-by-space energy models with over 1,500 rooms, reused from loads through to the energy model.",
  },
  {
    code: "B",
    name: "Loads & geothermal",
    tracking_name: "LG_Mechanical_CA-US_v1",
    audience: "Mechanical engineers and geothermal designers",
    service: "load modeling and geothermal sizing",
    one_liner: "HVAC load models and geothermal sizing in IES-VE",
    default_hook: "I came across {{company}}'s mechanical design work and wanted to reach out.",
    sector_default: "mechanical design",
    code_default: "ASHRAE 90.1",
    subjects: ["Load models for geothermal sizing", "HVAC loads in IES-VE for {{company}}"],
    steps: seq([
      [0, `{{hook}}\n\nGeothermal and HVAC sizing decisions are only as good as the load model behind them. We build room-by-room load models in IES-VE (ASHRAE Heat Balance Method) and split annual loads by system, such as preheat, reheat, make-up air and DHW, so it's clear what the ground loop really has to carry.\n\nI'm Anup Rathi, founder of Ecomatrix Engineering. We've done this on more than 30 mid-to-large projects in Canada.\n\nIs load modeling something you take outside help on?`],
      [4, `One more example of how the loads get used: on hospital projects we compare calculated loads against the CSA Z317.2 air-change requirements room by room, so the design team can see which one governs the airflow. The same model then becomes the energy model, so nothing is built twice.`],
      [10, `If you have a project at schematic or design development, we can run its loads as a reduced-rate pilot and walk your team through the results. That's usually the fastest way to see whether we fit your workflow.\n\nHere's my calendar if a short call makes sense: {{booking_link}}`],
      [21, `Closing the loop here. If loads or geothermal sizing ever get tight on time, I'm easy to reach. And if another person at {{company}} handles HVAC design, a name would be much appreciated.`],
    ]),
    proof_line: "we've built room-by-room IES-VE load models on more than 30 mid-to-large projects in Canada.",
  },
  {
    code: "C",
    name: "BIM production support",
    tracking_name: "BIM_Design_CA-US_v1",
    audience: "Architecture and engineering firms already on Revit",
    service: "BIM production",
    one_liner: "Revit production, coordination and drawing support",
    default_hook: "I came across {{company}}'s recent project work and wanted to reach out.",
    sector_default: "building design",
    code_default: "your project standards",
    subjects: ["Revit production support for {{company}}", "BIM capacity when deadlines stack up"],
    steps: seq([
      [0, `{{hook}}\n\nWhen drawing sets and coordination deadlines stack up, BIM teams usually feel it first. Hiring for a peak is slow, and the peak passes.\n\nI'm Anup Rathi, founder of Ecomatrix Engineering. Our BIM team works as an extension of yours: architectural and MEP modeling in Revit, coordination and clash detection, and drawing production to your templates and standards.\n\nIs extra BIM capacity useful for {{company}} this year?`],
      [4, `For context, our BIM team has modeled healthcare, education and multifamily buildings, with full architectural and MEP coordination. Because we also do energy and HVAC analysis, our MEP models are built by people who understand the systems, not only the geometry.`],
      [10, `A low-risk way to try us: send one floor, one discipline or one drawing package, and we'll deliver it in your template at a reduced pilot rate. If the quality holds, we talk about the next one.\n\nMy calendar, if a short call is easier: {{booking_link}}`],
      [21, `I'll leave it here for now. If BIM capacity becomes a need later, just reply to this email.\n\nIf someone else at {{company}} manages BIM or production, I'd appreciate a pointer.`],
    ]),
    proof_line: "our BIM team has modeled healthcare, education and multifamily buildings with full MEP coordination.",
  },
  {
    code: "D",
    name: "Scan to BIM",
    tracking_name: "S2B_ScanFirms_CA-US_v1",
    audience: "Laser-scanning and reality-capture firms",
    service: "Scan-to-BIM modeling",
    one_liner: "Scan-to-BIM modeling behind reality-capture teams",
    default_hook: "I came across {{company}}'s reality capture work and wanted to reach out.",
    sector_default: "reality capture",
    code_default: "your LOD spec",
    subjects: ["Modeling capacity for your scan projects", "Point cloud to Revit, on your deadlines"],
    steps: seq([
      [0, `{{hook}}\n\nScanning firms tell us the capture is the quick part. Turning the point cloud into a clean Revit model, at the right LOD and across all disciplines, is where schedules slip.\n\nI'm Anup Rathi, founder of Ecomatrix Engineering. We do Scan-to-BIM modeling for teams in North America: architectural, structural and MEP, to your LOD spec, delivered as your own work.\n\nDo you ever need extra modeling capacity behind your scans?`],
      [4, `We often work on retrofits and healthcare buildings, where the existing-conditions model has to be right because the design and phasing depend on it. We can work white-label, follow your QA checklist and deliver in your file structure.`],
      [10, `If it helps, send us one small scan (a single floor or building wing), and we'll model it at a reduced pilot rate so you can check the accuracy yourself.\n\nMy calendar for a short call: {{booking_link}}`],
      [21, `Closing the loop. If modeling capacity becomes a need, just reply here.\n\nIf someone else at {{company}} manages production or subcontractors, a name would be very helpful.`],
    ]),
    proof_line: "we model retrofits and healthcare buildings from point clouds, white-label and to your QA checklist.",
  },
  {
    code: "E",
    name: "BIM for contractors",
    tracking_name: "VDC_Contractors_CA-US_v1",
    audience: "General, mechanical and electrical contractors",
    service: "VDC and coordination modeling",
    one_liner: "construction modeling and coordination support",
    default_hook: "I came across {{company}}'s current construction work and wanted to reach out.",
    sector_default: "construction",
    code_default: "your standards",
    subjects: ["Coordination models for {{company}}'s projects", "VDC support for busy preconstruction"],
    steps: seq([
      [0, `{{hook}}\n\nWhen several projects start at once, VDC teams get stretched between coordination models, clash runs and shop drawings.\n\nI'm Anup Rathi, founder of Ecomatrix Engineering. We support contractors with MEP and architectural modeling in Revit, clash detection and coordination, and model-based shop drawings, working from your standards and on your schedule.\n\nWould extra VDC capacity help on your upcoming projects?`],
      [4, `Something we hear often: the design team's Revit model rarely reaches the contractor, because it holds the consultant's proprietary work. So it gets shelved, and the contractor rebuilds from the drawings.\n\nThat rebuild is exactly what we do. Our team models from design drawings every day for engineering consultants, so we know how design intent is drawn and where the gaps usually are.`],
      [10, `An easy way to test us: pick one floor or one trade on an upcoming project. We'll build it from your drawing set at a reduced pilot rate, and your VDC team can check it against your own standards.\n\nMy calendar, if a short call is easier: {{booking_link}}`],
      [21, `Closing the loop here. If modeling ahead of construction becomes a bottleneck, just reply to this email.\n\nIf someone else at {{company}} leads VDC or preconstruction, I'd be grateful for a name.`],
    ]),
    proof_line: "our team models from design drawings every day, so we know where the gaps in design intent usually are.",
  },
  {
    code: "F",
    name: "Revit families",
    tracking_name: "RF_Manufacturers_CA-US_v1",
    audience: "Building product manufacturers",
    service: "Revit families",
    one_liner: "parametric Revit families for building products",
    default_hook: "I came across {{company}}'s product range and wanted to reach out.",
    sector_default: "building products",
    code_default: "BIM library standards",
    subjects: ["Revit families for {{company}}'s products", "Getting your products into designers' models"],
    steps: seq([
      [0, `{{hook}}\n\nArchitects and engineers specify products they can drop straight into their Revit models. If a product's family is missing, heavy or inaccurate, it often gets swapped for one that isn't.\n\nI'm Anup Rathi, founder of Ecomatrix Engineering. We build parametric Revit families for building product manufacturers: light, accurate, with the right parameters and connectors, ready for your website or BIM libraries.\n\nAre BIM content and Revit families on your list for this year?`],
      [4, `Our modelers build custom Revit families as part of their project work for engineering and architecture firms, so we build them the way designers use them: light enough not to slow a model, with the parameters and connectors an MEP engineer actually schedules from.\n\nHappy to show you a family our team built for a recent project, so you can judge the quality.`],
      [10, `A simple start: send us the cut sheets for 3-5 products, and we'll build the families at a reduced pilot rate. You test them in a real project file before deciding on the rest of the range.\n\nMy calendar for a short call: {{booking_link}}`],
      [21, `I'll close the loop here. If BIM content comes up on your plans later, just reply.\n\nIf someone else at {{company}} looks after technical content or the product library, a name would be very helpful.`],
    ]),
    proof_line: "we build light Revit families with the parameters and connectors MEP engineers actually schedule from.",
  },
];
