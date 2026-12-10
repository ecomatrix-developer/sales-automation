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

export interface InstantlyEmail {
  id: string;
  eaccount: string;
  from_address_email: string | null;
  lead: string | null;
  campaign_id: string | null;
  thread_id: string | null;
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
  timestamp_last_contact?: string | null;
  payload?: Record<string, string> | null;
}

export interface InstantlyVerification {
  email: string;
  verification_status: "pending" | "verified" | "invalid";
  catch_all?: boolean | "pending";
}

export interface CampaignPayload {
  name: string;
  campaign_schedule: { schedules: { name: string; timing: { from: string; to: string }; days: Record<string, boolean>; timezone: string }[] };
  sequences: { steps: { type: "email"; delay: number; variants: { subject: string; body: string }[] }[] }[];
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
  listAccounts: () => call<{ items: { email: string; first_name: string; last_name: string; status?: number; daily_limit?: number }[] }>("GET", "/accounts?limit=100"),
  createCampaign: (p: CampaignPayload) => call<{ id: string }>("POST", "/campaigns", p),
  updateCampaign: (id: string, p: CampaignPayload) => call("PATCH", `/campaigns/${id}`, p),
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
  /** Filter by list_id or campaign; pass starting_after to page. */
  listLeads: (body: { list_id?: string; campaign?: string; starting_after?: string; enrichment_status?: number }) =>
    call<{ items: InstantlyLead[]; next_starting_after?: string }>("POST", "/leads/list", { ...body, limit: 100 }),
  verifyEmail: (email: string) => call<InstantlyVerification>("POST", "/email-verification", { email }),
  verificationStatus: (email: string) => call<InstantlyVerification>("GET", `/email-verification/${encodeURIComponent(email)}`),
  reply: (p: { reply_to_uuid: string; eaccount: string; subject: string; body: { text: string; html: string } }) =>
    call<InstantlyEmail>("POST", "/emails/reply", p),
  listReceived: (limit = 50) => call<{ items: InstantlyEmail[] }>("GET", `/emails?email_type=received&limit=${limit}`),
  previewSearch: (search_filters: Record<string, unknown>) =>
    call<{ number_of_leads: number; leads: { firstName?: string; lastName?: string; jobTitle?: string; location?: string; linkedIn?: string; companyName?: string }[] }>(
      "POST", "/supersearch-enrichment/preview-leads-from-supersearch", { search_filters }),
  enrichSearch: (p: { search_filters: Record<string, unknown>; limit: number; list_name: string; work_email_enrichment: boolean; skip_rows_without_email: boolean }) =>
    call<{ resource_id: string }>("POST", "/supersearch-enrichment/enrich-leads-from-supersearch", p),
  createWebhook: (target_hook_url: string, secret: string) =>
    call<{ id: string }>("POST", "/webhooks", { target_hook_url, event_type: "all_events", name: "Ecomatrix Outreach", headers: { "x-webhook-secret": secret } }),
};
