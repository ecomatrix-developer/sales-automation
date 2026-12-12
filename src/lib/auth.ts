import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { env, isDemo } from "./env";
import { db } from "./db";
import type { Role } from "./types";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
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
  if (isDemo) return { id: "00000000-0000-0000-0000-000000000000", email: "demo@ecomatrix.example", name: "Demo user", role: "super_admin" };
  if (!env.supabaseUrl) return null;
  const { data } = await (await supabaseServer()).auth.getUser();
  if (!data.user) return null;
  const profile = await db().get("profiles", { id: data.user.id });
  if (!profile?.active) return null;
  return { id: profile.id, email: profile.email, name: profile.full_name || profile.email, role: profile.role };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/** Permission matrix from section 2 of the build spec. */
const PERMISSIONS = {
  "team.manage": ["super_admin"],
  "settings.manage": ["super_admin"],
  "campaigns.manage": ["super_admin"],
  "agent.manage": ["super_admin"],
  "leads.edit": ["super_admin", "manager"],
  "leads.delete": ["super_admin"],
  "leads.bulk": ["super_admin"],
  "automation.run": ["super_admin"],
  "replies.draft": ["super_admin", "manager"],
  "replies.send": ["super_admin"],
  "integrations.manage": ["super_admin", "developer"],
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export const can = (role: Role, p: Permission) => (PERMISSIONS[p] as Role[]).includes(role);

export async function requirePermission(p: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, p)) throw new Error("Your role does not allow this action.");
  return user;
}
