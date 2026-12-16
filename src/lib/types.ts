import type { IcpConfig, LeadRun, Prospect } from "./leadgen/types";

export type Channel = "email" | "linkedin";
/** The three built-in roles decide what data a person may see. A custom role is based on one of them. */
export type BaseRole = "super_admin" | "manager" | "developer";
/** A built-in role name, or the key of a custom role. */
export type Role = string;

export interface RoleRow {
  key: string;
  name: string;
  base: BaseRole;
  permissions: string[];
  created_at: string;
}

export const STAGES = [
  { id: "ready", label: "Ready for automation", color: "#64748b" },
  { id: "started", label: "Automation started", color: "#334b7f" },
  { id: "contacted", label: "Contacted", color: "#3b6fd4", only: "email" },
  { id: "request_sent", label: "Request sent", color: "#3b6fd4", only: "linkedin" },
  { id: "accepted", label: "Request accepted", color: "#0a7ea4", only: "linkedin" },
  { id: "declined", label: "Request declined", color: "#9f4a62", only: "linkedin" },
  { id: "message_sent", label: "Message sent", color: "#4f5fc4", only: "linkedin" },
  { id: "followup_sent", label: "Follow-up sent", color: "#6d4fc4", only: "linkedin" },
  { id: "positive", label: "Positive", color: "#16915b" },
  { id: "neutral", label: "Neutral", color: "#c98a14" },
  { id: "negative", label: "Negative", color: "#c2453d" },
  { id: "out_of_office", label: "Out of office", color: "#7a5bb5" },
  { id: "meeting", label: "Meeting booked", color: "#0f8b8d" },
  { id: "dnd", label: "Do not disturb", color: "#2b2f38" },
] as const;
export type Stage = (typeof STAGES)[number]["id"];

/** The columns of one board: shared stages plus that channel's own. */
export const stagesFor = (channel: Channel) => STAGES.filter((s) => !("only" in s) || s.only === channel);
/** Stages where the sequence is still running. Any other stage ends it. */
export const PROGRESS_STAGES: Stage[] = ["contacted", "request_sent", "accepted", "message_sent", "followup_sent"];

export const LABELS = {
  interested: "Interested",
  question: "Question",
  not_now: "Not now",
  referral: "Referral / wrong person",
  out_of_office: "Out of office",
  not_interested: "Not interested",
  unsubscribe: "Unsubscribe",
  needs_human: "Needs a human",
} as const;
export type Label = keyof typeof LABELS;

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  active: boolean;
  created_at: string;
}

export interface Lead {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  email_status: "valid" | "risky" | "invalid" | "unknown";
  title: string;
  company: string;
  company_domain: string;
  website: string;
  linkedin_url: string | null;
  public_identifier: string | null;
  provider_id: string | null;
  phone: string;
  city: string;
  country: string;
  sector: string;
  building_code: string;
  hook: string;
  score: number | null;
  score_reason: string;
  best_campaign: string | null;
  source: "generated" | "upload" | "manual" | "inbound";
  search_id: string | null;
  bucket: number;
  owner_id: string | null;
  notes: string;
  follow_up_at: string | null;
  follow_up_note: string;
  custom: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface EmailStep {
  day: number;
  subject: string;
  body: string;
}
export interface LinkedinSequence {
  note: string;
  /** time is "HH:MM" in the sending time zone; without it the message is due when the window opens. */
  messages: { day: number; body: string; time?: string }[];
}
export interface Campaign {
  id: string;
  code: string;
  name: string;
  tracking_name: string;
  audience: string;
  service: string;
  one_liner: string;
  default_hook: string;
  sector_default: string;
  code_default: string;
  subjects: string[];
  steps: EmailStep[];
  /** Used as {{proof_line}} in the LinkedIn follow-up. */
  proof_line: string;
  /** Replaces {{sender_signature}} for this campaign. Empty means the owner's name. */
  signature: string;
  sender_emails: string[];
  daily_limit: number;
  instantly_campaign_id: string | null;
  status: "draft" | "approved" | "active" | "paused";
  synced_at: string | null;
  created_at: string;
}

export interface Account {
  id: string;
  channel: Channel;
  external_id: string;
  name: string;
  status: string;
  enabled: boolean;
  daily_cap: number | null;
  cap_date: string | null;
  invites_today: number;
  messages_today: number;
  next_send_after: string | null;
  created_at: string;
}

export interface Enrollment {
  id: string;
  lead_id: string;
  channel: Channel;
  /** Email only. LinkedIn runs one sequence for everyone. */
  campaign_id: string | null;
  stage: Stage;
  state: "active" | "stopped" | "completed";
  step: number;
  next_action_at: string | null;
  account_id: string | null;
  external_id: string | null;
  chat_id: string | null;
  connection_status: "none" | "pending" | "accepted" | "declined";
  retries: number;
  last_error: string | null;
  last_activity_at: string;
  created_at: string;
}

export interface Message {
  id: string;
  lead_id: string;
  channel: Channel;
  direction: "inbound" | "outbound";
  subject: string;
  body: string;
  external_id: string | null;
  thread_ref: string | null;
  account_ref: string | null;
  author: "sequence" | "ai_approved" | "human" | "lead";
  created_at: string;
}

export interface Draft {
  id: string;
  lead_id: string;
  channel: Channel;
  message_id: string | null;
  label: Label;
  sentiment: "positive" | "neutral" | "negative";
  reasoning: string;
  subject: string;
  body: string;
  status: "pending" | "sending" | "sent" | "rejected" | "failed" | "superseded";
  warnings: string[];
  history: { at: string; by: string; instruction: string; body: string }[];
  token_hash: string | null;
  token_expires_at: string | null;
  decided_by: string | null;
  sent_at: string | null;
  error: string | null;
  created_at: string;
}

export interface PromptVersion {
  id: string;
  version: number;
  content: string;
  note: string;
  active: boolean;
  created_by: string;
  created_at: string;
}

export interface KnowledgeDoc {
  id: string;
  name: string;
  content: string;
  enabled: boolean;
  created_at: string;
}

export interface Suppression {
  id: string;
  kind: "email" | "domain" | "linkedin";
  value: string;
  reason: string;
  created_at: string;
}

export interface Activity {
  id: string;
  actor: string;
  action: string;
  entity: string;
  entity_id: string | null;
  detail: string;
  created_at: string;
}

export interface Settings {
  sending_paused: boolean;
  linkedin_mode: "automated" | "manual";
  email_daily_limit: number;
  linkedin_cap_min: number;
  linkedin_cap_max: number;
  linkedin_send_note: boolean;
  /** Hours between someone accepting a LinkedIn invitation and the first message going out. */
  linkedin_first_message_hours: number;
  /** When each email campaign sends, by campaign id. A campaign without one uses the workspace window. */
  campaign_times: Record<string, { from: string; to: string }>;
  track_opens: boolean;
  track_clicks: boolean;
  /** Take finished, replied, bounced and unsubscribed people out of Instantly to free contact space. */
  instantly_cleanup: boolean;
  /** Days to keep someone after their last email before a finished sequence is removed. */
  cleanup_after_days: number;
  /** Safety controls. The user's choice and responsibility. */
  linkedin_messages_per_day: number;
  linkedin_gap_min: number;
  linkedin_gap_max: number;
  linkedin_warmup: boolean;
  linkedin_auto_stop: boolean;
  window_start: string;
  window_end: string;
  /** 0 = Sunday */
  send_days: number[];
  timezone: string;
  owner_name: string;
  owner_email: string;
  alert_all_replies: boolean;
  draft_for_inbound: boolean;
  managers_can_approve: boolean;
  booking_link: string;
  postal_address: string;
  signature: string;
  bounce_threshold: number;
  max_per_company_week: number;
  /** Days before someone who said "not now" comes back as a follow-up. */
  nurture_days: number;
  /** Days to wait after a LinkedIn invitation before the same person's email starts. */
  email_after_linkedin_days: number;
  ai_model: string;
  icp: IcpConfig;
  linkedin_sequence: LinkedinSequence;
  linkedin_sequence_approved: boolean;
}

export interface Tables {
  profiles: Profile;
  roles: RoleRow;
  settings: { id: string; data: Partial<Settings> };
  campaigns: Campaign;
  accounts: Account;
  leads: Lead;
  lead_runs: LeadRun;
  prospects: Prospect;
  enrollments: Enrollment;
  messages: Message;
  drafts: Draft;
  prompt_versions: PromptVersion;
  knowledge_docs: KnowledgeDoc;
  suppression: Suppression;
  activity: Activity;
  webhook_events: { id: string; provider: string; event_key: string; payload: unknown; error: string | null; created_at: string };
}
