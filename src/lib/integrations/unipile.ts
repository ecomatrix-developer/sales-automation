import "server-only";
import { env } from "../env";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!env.unipileDsn || !env.unipileKey) throw new Error("Unipile is not connected. Set UNIPILE_DSN and UNIPILE_API_KEY.");
  const isForm = body instanceof FormData;
  const res = await fetch(`https://${env.unipileDsn}/api/v1${path}`, {
    method,
    headers: { "X-API-KEY": env.unipileKey, accept: "application/json", ...(body && !isForm ? { "Content-Type": "application/json" } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Unipile ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.append(k, v));
  return f;
};

export const unipile = {
  listAccounts: () => call<{ items: { id: string; name: string; type: string; sources?: { status: string }[] }[] }>("GET", "/accounts"),
  getProfile: (identifier: string, accountId: string) =>
    call<{ provider_id: string; public_identifier?: string; first_name?: string; last_name?: string; headline?: string; network_distance?: string; is_relationship?: boolean; invitation?: { type: string; status: string } }>(
      "GET", `/users/${encodeURIComponent(identifier)}?account_id=${encodeURIComponent(accountId)}`),
  invite: (account_id: string, provider_id: string, message?: string) =>
    call<{ invitation_id: string }>("POST", "/users/invite", { account_id, provider_id, ...(message ? { message } : {}) }),
  sentInvitations: (accountId: string, cursor: string | null) =>
    call<{ items: { invited_user_id: string | null; invited_user_public_id: string | null }[]; cursor: string | null }>(
      "GET", `/users/invite/sent?account_id=${encodeURIComponent(accountId)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
  startChat: (account_id: string, providerId: string, text: string) =>
    call<{ chat_id: string; message_id?: string }>("POST", "/chats", form({ account_id, attendees_ids: providerId, text })),
  sendInChat: (chatId: string, text: string) =>
    call<{ message_id: string }>("POST", `/chats/${encodeURIComponent(chatId)}/messages`, form({ text })),
  searchParameters: (accountId: string, type: string, keywords: string) =>
    call<{ items: { id: string; title: string }[] }>("GET", `/linkedin/search/parameters?account_id=${accountId}&type=${type}&keywords=${encodeURIComponent(keywords)}&limit=5`),
  searchPeople: (accountId: string, body: { keywords?: string; location?: number[] }) =>
    call<{ items: { id: string; name: string; headline?: string; location?: string; profile_url?: string }[]; paging?: { total_count: number } }>(
      "POST", `/linkedin/search?account_id=${accountId}&limit=50`, { api: "classic", category: "people", ...body }),
  hostedAuthLink: (p: { name: string; notify_url: string; success_redirect_url: string }) =>
    call<{ url: string }>("POST", "/hosted/accounts/link", {
      type: "create",
      providers: ["LINKEDIN"],
      api_url: `https://${env.unipileDsn}`,
      expiresOn: new Date(Date.now() + 30 * 60_000).toISOString(),
      ...p,
    }),
  createWebhook: (source: "messaging" | "users" | "account_status", request_url: string, secret: string) =>
    call<{ webhook_id: string }>("POST", "/webhooks", {
      source,
      request_url,
      name: `Ecomatrix ${source}`,
      headers: [{ key: "Content-Type", value: "application/json" }, { key: "x-webhook-secret", value: secret }],
    }),
};
