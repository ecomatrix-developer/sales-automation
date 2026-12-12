import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { env, isDemo } from "./env";
import { db } from "./db";
import type { BaseRole, Role } from "./types";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  /** The role key shown to people: super_admin, manager, developer, or a custom role's key. */
  role: Role;
  roleName: string;
  /** The built-in role that decides which data is visible (all, own leads, or masked). */
  base: BaseRole;
  permissions: Permission[];
}

export async function supabaseServer() {
  if (!env.supabaseUrl || !env.supabaseAnonKey)
    throw new Error("Supabase is not configured. Add the Supabase environment variables.");
  const store = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* called from a Server Component: the proxy refreshes cookies instead */
        }
      },
    },
  });
}

/** Cached for the length of one request: the layout and the page both ask, and each ask is a network call. */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  if (isDemo) return sessionFor({ id: "00000000-0000-0000-0000-000000000000", email: "demo@ecomatrix.example", name: "Demo user", role: "super_admin" });
  if (!env.supabaseUrl) return null;
  const { data } = await (await supabaseServer()).auth.getUser();
  if (!data.user) return null;
  const profile = await db().get("profiles", { id: data.user.id });
  if (!profile?.active) return null;
  return sessionFor({ id: profile.id, email: profile.email, name: profile.full_name || profile.email, role: profile.role });
});

async function sessionFor(p: { id: string; email: string; name: string; role: Role }): Promise<SessionUser> {
  const def = await roleDefinition(p.role);
  return { ...p, roleName: def.name, base: def.base, permissions: def.permissions };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/** What each permission means, for the roles screen. */
export const PERMISSION_LABELS = {
  "team.manage": "Invite and manage team members and roles",
  "settings.manage": "Business settings, sending rules, ideal customer",
  "campaigns.manage": "Create, edit and approve campaigns and sequences",
  "agent.manage": "Edit the reply agent and its knowledge",
  "leads.edit": "Edit leads, notes and follow-ups, log activities",
  "leads.delete": "Delete and merge leads",
  "leads.bulk": "Import, export, bulk actions, assign leads, lead generator",
  "automation.run": "Start automation and run sync",
  "replies.draft": "See incoming replies and drafts",
  "replies.send": "Approve and send replies",
  "integrations.manage": "Connect mailboxes, LinkedIn and integrations",
  "reports.view": "See reports and analytics",
} as const;
export type Permission = keyof typeof PERMISSION_LABELS;
export const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS) as Permission[];

/** Built-in roles, from section 2 of the build spec. */
export const BUILT_IN: Record<BaseRole, { name: string; base: BaseRole; permissions: Permission[] }> = {
  super_admin: { name: "Super admin", base: "super_admin", permissions: ALL_PERMISSIONS },
  manager: { name: "Manager", base: "manager", permissions: ["leads.edit", "replies.draft", "reports.view"] },
  developer: { name: "Developer", base: "developer", permissions: ["integrations.manage"] },
};

/** Looks up a built-in or custom role. An unknown key gets no access at all. */
export async function roleDefinition(role: Role): Promise<{ name: string; base: BaseRole; permissions: Permission[] }> {
  if (role in BUILT_IN) return BUILT_IN[role as BaseRole];
  const custom = await db().get("roles", { key: role });
  if (!custom) return { name: role, base: "developer", permissions: [] };
  return { name: custom.name, base: custom.base, permissions: custom.permissions.filter((p): p is Permission => p in PERMISSION_LABELS) };
}

export const can = (user: Pick<SessionUser, "permissions">, p: Permission) => user.permissions.includes(p);

export async function requirePermission(p: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, p)) throw new Error("Your role does not allow this action.");
  return user;
}

/** For pages: send people without access back to the dashboard instead of showing an error. */
export async function requirePageAccess(p: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, p)) redirect("/dashboard");
  return user;
}
