import "server-only";
import { db, UniqueViolation } from "./db";
import { CAMPAIGN_SEEDS, DEFAULT_PROMPT, DEFAULT_SETTINGS } from "./seed-data";
import type { Lead, Settings } from "./types";

export const now = () => new Date().toISOString();

export async function getSettings(): Promise<Settings> {
  const row = await db().get("settings", { id: "main" });
  return { ...DEFAULT_SETTINGS, ...(row?.data ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>) {
  const row = await db().get("settings", { id: "main" });
  const data = { ...(row?.data ?? {}), ...patch };
  if (row) await db().update("settings", { id: "main" }, { data });
  else await db().insert("settings", [{ id: "main", data }]);
}

export async function log(actor: string, action: string, entity = "", entity_id: string | null = null, detail = "") {
  await db().insert("activity", [{ actor, action, entity, entity_id, detail: detail.slice(0, 1000), created_at: now() }]);
}

let seeded = false;
/** Creates the six service campaigns and the first master prompt on an empty database. */
export async function ensureSeed() {
  if (seeded) return;
  const existing = await db().list("campaigns", {}, { limit: 1 });
  if (!existing.length) {
    try {
      await db().insert("campaigns", CAMPAIGN_SEEDS.map((c) => ({ ...c, sender_emails: [], daily_limit: 20, status: "draft" as const })));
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
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
};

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
