import "server-only";
import { db } from "./db";
import type { SessionUser } from "./auth";
import type { Lead } from "./types";

const mask = (v: string | null) => (v ? v.replace(/^(.).*(@.*)?$/, (_, a, d) => `${a}•••${d ?? ""}`) : v);

/** Managers see their own leads plus the unassigned pool; developers see masked data. */
export function scopeLeads(user: SessionUser, leads: Lead[]): Lead[] {
  if (user.base === "super_admin") return leads;
  if (user.base === "manager") return leads.filter((l) => !l.owner_id || l.owner_id === user.id);
  return leads.map((l) => ({
    ...l, email: mask(l.email), phone: l.phone ? "•••" : "", last_name: l.last_name.slice(0, 1), linkedin_url: null, public_identifier: l.public_identifier ? "•••" : null, notes: "",
  }));
}

/** Only the people a page actually shows, instead of the whole lead table. */
export async function leadsByIds(user: SessionUser, ids: string[]) {
  const unique = [...new Set(ids)];
  return unique.length ? scopeLeads(user, await db().list("leads", { id: unique })) : [];
}

export async function visibleLeads(user: SessionUser) {
  return scopeLeads(user, await db().list("leads", {}, { orderBy: "created_at", desc: true }));
}
