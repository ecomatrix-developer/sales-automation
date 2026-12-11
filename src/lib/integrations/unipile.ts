import "server-only";
import { env } from "../env";

const BASE = "https://api.unipile.com/v2";

export class UnipileError extends Error {
  constructor(public status: number, public type: string, public detail: string) {
    super(`Unipile ${status}: ${detail || type}`);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!env.unipileKey) throw new Error("Unipile is not connected. Set UNIPILE_API_KEY.");
  const res = await fetch(BASE + path, {
    method,
    headers: { "X-API-KEY": env.unipileKey, accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json: { type?: string; title?: string; detail?: string } = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    if (res.ok) throw new Error("Unipile returned an unreadable response.");
  }
  if (!res.ok) throw new UnipileError(res.status, json.type ?? "", json.detail ?? json.title ?? text.slice(0, 200));
  return json as T;
}

const p = (v: string) => encodeURIComponent(v);
const query = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  return q.size ? `?${q}` : "";
};

export interface UnipileAccount {
  id: string;
  name?: string;
  provider: string;
  status: "running" | "errored" | "disconnected" | "degraded" | "partial";
}
export interface UnipileUser {
  id: string;
  public_identifier?: string;
  display_name?: string;
}
export interface UnipileProfile extends UnipileUser {
  specifics?: { network_distance?: string; relation_request_status?: string } | null;
}
export interface UnipileChat {
  id: string;
  user_id?: string;
  is_1to1: boolean;
  last_message_timestamp?: string;
}
export interface UnipileMessage {
  id: string;
  chat_id: string;
  sender_id: string;
  text?: string;
  timestamp: string;
  is_sender: boolean;
  is_event?: boolean;
  is_deleted?: boolean;
  sender?: UnipileUser;
}
export interface Page<T> {
  data: T[];
  next_cursor?: string;
}
export interface UnipileWebhook {
  id: string;
  url: string;
  secret: string;
}

const firstId = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v[0] : (v ?? undefined));

export const unipile = {
  listAccounts: () => call<{ data: UnipileAccount[] }>("GET", "/accounts/?provider=linkedin&limit=100"),
  getAccount: (id: string) => call<UnipileAccount>("GET", `/accounts/${p(id)}`),
  deleteAccount: (id: string) => call("DELETE", `/accounts/${p(id)}`),
  /** Hosted sign-in page. Pass accountId to reconnect an existing account. */
  authLink: (a: { redirectUri: string; accountId?: string }) =>
    call<{ link: string }>("POST", "/auth/link", {
      ...(a.accountId ? { account_id: a.accountId } : { providers: "linkedin" }),
      redirect_uri: a.redirectUri,
      expires_on: new Date(Date.now() + 30 * 60_000).toISOString(),
      config: { linkedin: { products: ["classic"], allow_product_selection: false } },
    }),

  getProfile: (accountId: string, identifier: string) =>
    call<UnipileProfile>("GET", `/${p(accountId)}/users/${p(identifier)}?variant=linkedin_classic`),
  invite: (accountId: string, userId: string, message?: string) =>
    call("POST", `/${p(accountId)}/users/me/relation-requests`, { user_id: userId, ...(message ? { message } : {}) }),
  sentInvitations: (accountId: string, cursor?: string) =>
    call<Page<{ id: string; user?: UnipileUser }>>("GET", `/${p(accountId)}/users/me/relation-requests${query({ type: "sent", limit: 100, cursor })}`),
  relations: (accountId: string, cursor?: string) =>
    call<Page<{ id: string; user: UnipileUser }>>("GET", `/${p(accountId)}/users/me/relations${query({ limit: 100, cursor })}`),

  chats: (accountId: string, cursor?: string) => call<Page<UnipileChat>>("GET", `/${p(accountId)}/chats${query({ limit: 50, cursor })}`),
  getChat: (accountId: string, chatId: string) => call<UnipileChat>("GET", `/${p(accountId)}/chats/${p(chatId)}`),
  chatMessages: (accountId: string, chatId: string) => call<Page<UnipileMessage>>("GET", `/${p(accountId)}/chats/${p(chatId)}/messages?limit=20`),
  startChat: async (accountId: string, userId: string, text: string) => {
    const r = await call<{ chat_id: string; message_id?: string | string[] | null }>("POST", `/${p(accountId)}/inboxes/CLASSIC_PRIMARY/chats/send`, { users_ids: [userId], text });
    return { chat_id: r.chat_id, message_id: firstId(r.message_id) };
  },
  sendInChat: async (accountId: string, chatId: string, text: string) => {
    const r = await call<{ message_id?: string | string[] | null }>("POST", `/${p(accountId)}/chats/${p(chatId)}/messages/send`, { text });
    return { message_id: firstId(r.message_id) };
  },

  listWebhooks: () => call<{ data: UnipileWebhook[] }>("GET", "/webhooks/endpoints/?limit=100"),
  createWebhook: (url: string) =>
    call<UnipileWebhook>("POST", "/webhooks/endpoints/", {
      url,
      description: "Ecomatrix Outreach",
      trigger_events: [
        "message.new", "relation.new", "account.add", "account.reconnect",
        "account.status.running", "account.status.disconnected", "account.status.errored",
      ],
    }),
};
