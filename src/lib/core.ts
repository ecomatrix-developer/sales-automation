import "server-only";
import { cache } from "react";
import { db, UniqueViolation } from "./db";
import { env, learnPublicUrl } from "./env";
import { DEFAULT_PROMPT, DEFAULT_SETTINGS } from "./seed-data";
import type { Lead, Settings } from "./types";

export const now = () => new Date().toISOString();

const settingsOnce = cache(async (): Promise<Settings> => {
  const row = await db().get("settings", { id: "main" });
  return { ...DEFAULT_SETTINGS, ...(row?.data ?? {}) };
});

/** Read once per request (pages, layout and actions all ask), fresh on every new request. */
export const getSettings = (): Promise<Settings> => settingsOnce().then((s) => ({ ...s }));

export async function saveSettings(patch: Partial<Settings>) {
  const row = await db().get("settings", { id: "main" });
  const data = { ...(row?.data ?? {}), ...patch };
  if (row) await db().update("settings", { id: "main" }, { data });
  else await db().insert("settings", [{ id: "main", data }]);
}

export async function log(actor: string, action: string, entity = "", entity_id: string | null = null, detail = "") {
  await db().insert("activity", [{ actor, action, entity, entity_id, detail: detail.slice(0, 1000), created_at: now() }]);
  // Anything the app records as failed is also emailed to the error address, with a link to where it happened.
  if (/failed$/.test(action) && !action.startsWith("alert.")) {
    const { reportError, linkFor } = await import("./services/errors");
    await reportError({ what: action.replace(/[._]/g, " "), message: detail || "No details were given.", where: entity ? `${entity}${entity_id ? ` ${entity_id}` : ""}` : undefined, link: linkFor(entity) });
  }
}

let seeded = false;
/** Creates the first master prompt on an empty database. Campaigns are made by the team. */
export async function ensureSeed() {
  if (seeded) return;
  const existing = await db().list("prompt_versions", {}, { limit: 1 });
  if (!existing.length) {
    try {
      await db().insert("prompt_versions", [{ version: 1, content: DEFAULT_PROMPT, note: "Initial prompt", active: true, created_by: "system" }]);
    } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
    }
  }
  seeded = true;
}

/* ------------------------------------------------------------ Normalising */

export const normEmail = (v?: string | null) => {
  const s = (v ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
};

export const normDomain = (v?: string | null) => {
  const s = (v ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  return s.includes(".") ? s : "";
};

export const linkedinIdentifier = (url?: string | null) => {
  const m = (url ?? "").match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  // Member ids ("ACwAA…", returned by LinkedIn searches) are case sensitive; public names are not.
  return isMemberId(id) ? id : id.toLowerCase();
};
export const isMemberId = (id?: string | null) => /^AC[a-z]AA[A-Za-z0-9_-]{15,}$/.test(id ?? "");

const FREE_MAIL = new Set(["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com", "live.com", "aol.com", "proton.me", "protonmail.com"]);
export const companyDomainFromEmail = (email: string | null) => {
  const d = email?.split("@")[1] ?? "";
  return FREE_MAIL.has(d) ? "" : d;
};

/** Returns the reason if this lead must never be contacted. */
export async function suppressionReason(lead: Pick<Lead, "email" | "company_domain" | "public_identifier">): Promise<string | null> {
  const checks: ["email" | "domain" | "linkedin", string | null | undefined][] = [
    ["email", lead.email?.toLowerCase()],
    ["domain", lead.company_domain || lead.email?.split("@")[1]],
    ["linkedin", lead.public_identifier],
  ];
  for (const [kind, value] of checks) {
    if (!value) continue;
    const hit = await db().get("suppression", { kind, value });
    if (hit) return `${kind} ${value} is on do-not-contact (${hit.reason || "no reason given"})`;
  }
  return null;
}

export async function suppress(kind: "email" | "domain" | "linkedin", value: string, reason: string) {
  try {
    await db().insert("suppression", [{ kind, value: value.trim().toLowerCase(), reason }]);
  } catch (e) {
    if (!(e instanceof UniqueViolation)) throw e;
  }
}

/** Replaces {{merge_fields}}. Unknown fields become empty. */
export function render(template: string, vars: Record<string, string | undefined>) {
  return template
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


/* ------------------------------------------------------------ Public address */

let loadedAt = 0;
/**
 * Emails must link to the live site, never to localhost. The live site saves its own address
 * whenever it is opened or called; any process (including a local one) reads it back before it writes a link.
 */
export async function ensurePublicUrl() {
  if (env.appUrl.startsWith("https://") && Date.now() - loadedAt < 60_000) return;
  loadedAt = Date.now();
  const row = await db().get("settings", { id: "public_url" });
  const url = String((row?.data as { url?: string } | undefined)?.url ?? "");
  if (url.startsWith("https://")) learnPublicUrl(url);
}

/** Called from requests that arrive on the live domain. */
export async function rememberPublicUrl(host: string | null) {
  if (!host || /^(localhost|127\.|0\.0\.0\.0|\[)/.test(host) || host.endsWith(".local")) return;
  const url = `https://${host}`;
  learnPublicUrl(url);
  const row = await db().get("settings", { id: "public_url" });
  if ((row?.data as { url?: string } | undefined)?.url === url) return;
  const data = { url } as never;
  if (row) await db().update("settings", { id: "public_url" }, { data });
  else await db().insert("settings", [{ id: "public_url", data }]);
}
