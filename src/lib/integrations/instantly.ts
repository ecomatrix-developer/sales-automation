import "server-only";
import { env } from "../env";

const BASE = "https://api.instantly.ai/api/v2";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!env.instantlyKey) throw new Error("Instantly is not connected. Set INSTANTLY_API_KEY.");
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${env.instantlyKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Instantly ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

export interface InstantlyAccount {
  email: string;
  first_name?: string;
  last_name?: string;
  /** 1 active, 2 paused, negative values are connection or sending errors */
  status?: number;
  /** 1 warming up */
  warmup_status?: number;
  daily_limit?: number | null;
  stat_warmup_score?: number | null;
}

/** Details needed to connect a mailbox with a password. 1 = custom IMAP/SMTP, 2 = Google. */
export interface NewMailbox {
  email: string;
  first_name: string;
  last_name: string;
  provider_code: 1 | 2;
  imap_username: string;
  imap_password: string;
  imap_host: string;
  imap_port: number;
  smtp_username: string;
  smtp_password: string;
  smtp_host: string;
  smtp_port: number;
  daily_limit: number;
}

export interface CampaignStats {
  campaign_id: string;
  leads_count: number;
  contacted_count: number;
  emails_sent_count: number;
  reply_count: number;
  bounced_count: number;
  unsubscribed_count: number;
  completed_count: number;
}

export interface InstantlyEmail {
  id: string;
  eaccount: string;
  from_address_email: string | null;
  lead: string | null;
  campaign_id: string | null;
  thread_id: string | null;
  /** 1 sent by a campaign, 2 received, 3 sent by hand, 4 scheduled */
  ue_type?: number | null;
  subject: string;
  body?: { text?: string; html?: string };
  timestamp_email?: string;
}

export interface InstantlyLead {
  id: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  company_domain?: string;
  job_title?: string;
  website?: string;
  /** 1 active, 2 paused, 3 completed, -1 bounced, -2 unsubscribed, -3 skipped */
  status?: number;
  email_reply_count?: number;
  email_open_count?: number;
  email_click_count?: number;
  campaign?: string | null;
  list_id?: string | null;
  timestamp_last_contact?: string | null;
  timestamp_last_open?: string | null;
  timestamp_last_click?: string | null;
  timestamp_last_reply?: string | null;
  payload?: Record<string, string> | null;
}

export interface InstantlyVerification {
  email: string;
  verification_status: "pending" | "verified" | "invalid";
  catch_all?: boolean | "pending";
}

/** Totals for a date range, or for one campaign. */
export interface EmailTotals {
  emails_sent_count: number;
  contacted_count: number;
  open_count_unique: number;
  link_click_count_unique: number;
  reply_count_unique: number;
  bounced_count: number;
  unsubscribed_count: number;
}
export interface CampaignTotals extends EmailTotals {
  campaign_id: string;
  campaign_name: string;
  leads_count: number;
  completed_count: number;
}
export interface DayTotals {
  date: string;
  sent: number;
  contacted: number;
  unique_opened: number;
  unique_replies: number;
  unique_clicks: number;
}
export interface MailboxDay extends DayTotals {
  email_account: string;
  bounced: number;
}
export interface StepTotals {
  step: string | number | null;
  variant: string | number | null;
  sent: number;
  unique_opened: number;
  unique_replies: number;
  unique_clicks: number;
}
export interface WarmupTotals {
  sent?: number;
  landed_inbox?: number;
  landed_spam?: number;
  health_score?: number;
}
export interface PlanDetails {
  subscriptions?: { outreach?: { plan_name?: string; total_lead_limit?: number; current_lead_count?: number } };
}

export interface CampaignPayload {
  name: string;
  campaign_schedule: { schedules: { name: string; timing: { from: string; to: string }; days: Record<string, boolean>; timezone: string }[] };
  sequences: { steps: { type: "email"; delay: number; delay_unit: "hours" | "days"; variants: { subject: string; body: string }[] }[] }[];
  email_list: string[];
  daily_limit: number;
  stop_on_reply: boolean;
  stop_on_auto_reply: boolean;
  text_only: boolean;
  open_tracking: boolean;
  link_tracking: boolean;
  insert_unsubscribe_header: boolean;
}

export const instantly = {
  listAccounts: () => call<{ items: InstantlyAccount[] }>("GET", "/accounts?limit=100"),
  addAccount: (mailbox: NewMailbox) => call<InstantlyAccount>("POST", "/accounts", mailbox),
  updateAccount: (email: string, patch: { daily_limit?: number }) => call("PATCH", `/accounts/${encodeURIComponent(email)}`, patch),
  accountAction: (email: string, action: "pause" | "resume") => call("POST", `/accounts/${encodeURIComponent(email)}/${action}`, {}),
  removeAccount: (email: string) => call("DELETE", `/accounts/${encodeURIComponent(email)}`),
  warmup: (email: string, on: boolean) => call("POST", `/accounts/warmup/${on ? "enable" : "disable"}`, { emails: [email] }),
  startOauth: (provider: "google" | "microsoft") => call<{ session_id: string; auth_url: string }>("POST", `/oauth/${provider}/init`),
  oauthStatus: (sessionId: string) =>
    call<{ status: "pending" | "success" | "error" | "expired"; email?: string; error_description?: string }>("GET", `/oauth/session/status/${encodeURIComponent(sessionId)}`),
  campaignStats: (id: string) => call<CampaignStats[]>("GET", `/campaigns/analytics?id=${encodeURIComponent(id)}`),
  createCampaign: (p: CampaignPayload) => call<{ id: string }>("POST", "/campaigns", p),
  updateCampaign: (id: string, p: CampaignPayload) => call("PATCH", `/campaigns/${id}`, p),
  deleteCampaign: (id: string) => call("DELETE", `/campaigns/${id}`),
  activate: (id: string) => call("POST", `/campaigns/${id}/activate`, {}),
  pause: (id: string) => call("POST", `/campaigns/${id}/pause`, {}),
  addLeads: (campaign_id: string, leads: Record<string, unknown>[]) =>
    call<{ leads_uploaded: number; created_leads: { index: number; id: string; email: string }[] }>("POST", "/leads/add", {
      campaign_id,
      leads,
      skip_if_in_workspace: false,
      skip_if_in_campaign: true,
    }),
  deleteLead: (id: string) => call("DELETE", `/leads/${id}`),
  getLead: (id: string) => call<InstantlyLead>("GET", `/leads/${id}`),
  planDetails: () => call<PlanDetails>("GET", "/workspace-billing/plan-details"),
  overview: (from: string, to: string) => call<EmailTotals>("GET", `/campaigns/analytics/overview?start_date=${from}&end_date=${to}`),
  allCampaignTotals: (from: string, to: string) => call<CampaignTotals[]>("GET", `/campaigns/analytics?start_date=${from}&end_date=${to}`),
  dailyTotals: (from: string, to: string) => call<DayTotals[]>("GET", `/campaigns/analytics/daily?start_date=${from}&end_date=${to}`),
  stepTotals: (campaignId: string) => call<StepTotals[]>("GET", `/campaigns/analytics/steps?campaign_id=${encodeURIComponent(campaignId)}`),
  /** Instantly refuses a large request without the mailbox filter. */
  mailboxDaily: (email: string, from: string, to: string) =>
    call<MailboxDay[]>("GET", `/accounts/analytics/daily?emails=${encodeURIComponent(email)}&start_date=${from}&end_date=${to}`),
  /** Where warm-up mail landed: the only inbox-or-spam figure Instantly measures without a placement test. */
  warmupTotals: (emails: string[]) => call<{ aggregate_data?: Record<string, WarmupTotals> }>("POST", "/accounts/warmup-analytics", { emails }),
  deleteLeads: (campaign_id: string, ids: string[]) => call<{ count: number }>("DELETE", "/leads", { campaign_id, ids }),
  /** Sent and received mail, newest first. Pass a lead's address to see only theirs. Limited to 20 calls a minute. */
  listEmails: (lead?: string) => call<{ items: InstantlyEmail[] }>("GET", `/emails?limit=100${lead ? `&lead=${encodeURIComponent(lead)}` : ""}`),
  /** Filter by list_id or campaign; pass starting_after to page. */
  listLeads: (body: { list_id?: string; campaign?: string; starting_after?: string; enrichment_status?: number }) =>
    call<{ items: InstantlyLead[]; next_starting_after?: string }>("POST", "/leads/list", { ...body, limit: 100 }),
  verifyEmail: (email: string) => call<InstantlyVerification>("POST", "/email-verification", { email }),
  verificationStatus: (email: string) => call<InstantlyVerification>("GET", `/email-verification/${encodeURIComponent(email)}`),
  reply: (p: { reply_to_uuid: string; eaccount: string; subject: string; body: { text: string; html: string } }) =>
    call<InstantlyEmail>("POST", "/emails/reply", p),
  /** Without emode_all, mail that is not a campaign reply (Instantly's "Others") is left out. */
  listReceived: (limit = 50) => call<{ items: InstantlyEmail[] }>("GET", `/emails?email_type=received&mode=emode_all&limit=${limit}`),
  previewSearch: (search_filters: Record<string, unknown>) =>
    call<{ number_of_leads: number; leads: { firstName?: string; lastName?: string; jobTitle?: string; location?: string; linkedIn?: string; companyName?: string }[] }>(
      "POST", "/supersearch-enrichment/preview-leads-from-supersearch", { search_filters }),
  enrichSearch: (p: { search_filters: Record<string, unknown>; limit: number; list_name: string; work_email_enrichment: boolean; skip_rows_without_email: boolean }) =>
    call<{ resource_id: string }>("POST", "/supersearch-enrichment/enrich-leads-from-supersearch", p),
  createWebhook: (target_hook_url: string, secret: string) =>
    call<{ id: string }>("POST", "/webhooks", { target_hook_url, event_type: "all_events", name: "Ecomatrix Outreach", headers: { "x-webhook-secret": secret } }),
};
