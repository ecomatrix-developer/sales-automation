"use server";

import { run } from "./run";
import { BUILT_IN, ALL_PERMISSIONS, requirePermission, roleDefinition } from "../auth";
import { adminClient, db } from "../db";
import { isDemo } from "../env";
import { log, now } from "../core";
import type { BaseRole, Role } from "../types";

const live = async () => {
  const user = await requirePermission("team.manage");
  if (isDemo) throw new Error("Demo mode has no real sign-in. Connect Supabase to manage people.");
  return user;
};

const checkPassword = (p: string) => {
  if (p.length < 10) throw new Error("Use a password of at least 10 characters.");
};

async function assertRoleExists(role: Role) {
  if (role in BUILT_IN) return;
  if (!(await db().get("roles", { key: role }))) throw new Error("That role does not exist.");
}

/** Creates the sign-in and the profile in one step, so the person can log in straight away. */
export async function createUser(input: { email: string; name: string; password: string; role: Role }) {
  return run(async () => {
    const admin = await live();
    const email = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
    if (!input.name.trim()) throw new Error("Enter the person's name.");
    checkPassword(input.password);
    await assertRoleExists(input.role);
    const { data, error } = await adminClient().auth.admin.createUser({ email, password: input.password, email_confirm: true, user_metadata: { full_name: input.name.trim() } });
    if (error || !data.user) throw new Error(/already|registered|exists/i.test(error?.message ?? "") ? "Someone with that email already has an account." : (error?.message ?? "Could not create the account."));
    await db().insert("profiles", [{ id: data.user.id, email, full_name: input.name.trim(), role: input.role, active: true, created_at: now() }]);
    await log(admin.name, "team.created", "profile", data.user.id, `${email} as ${input.role}`);
    return `${input.name.trim()} can now sign in with ${email}.`;
  });
}

export async function updateUser(id: string, patch: { role?: Role; active?: boolean; full_name?: string }) {
  return run(async () => {
    const admin = await live();
    if (id === admin.id && (patch.role !== undefined || patch.active === false)) throw new Error("You cannot change or deactivate your own access.");
    if (patch.role) await assertRoleExists(patch.role);
    // Never leave the workspace without anyone who can manage people.
    if (patch.role || patch.active === false) {
      const target = await db().get("profiles", { id });
      const remaining = (await db().list("profiles", { active: true })).filter((p) => p.id !== id);
      const adminsLeft = await Promise.all(remaining.map(async (p) => (await roleDefinition(p.role)).permissions.includes("team.manage")));
      const stillManages = patch.role ? (await roleDefinition(patch.role)).permissions.includes("team.manage") && patch.active !== false : false;
      if (target && !adminsLeft.some(Boolean) && !stillManages) throw new Error("Someone must keep permission to manage the team.");
    }
    await db().update("profiles", { id }, patch);
    await log(admin.name, "team.updated", "profile", id, JSON.stringify(patch));
    return "Saved.";
  });
}

export async function setUserPassword(id: string, password: string) {
  return run(async () => {
    const admin = await live();
    checkPassword(password);
    const { error } = await adminClient().auth.admin.updateUserById(id, { password });
    if (error) throw new Error(error.message);
    await log(admin.name, "team.password_reset", "profile", id);
    return "Password changed. Share it with the person privately.";
  });
}

export async function deleteUser(id: string) {
  return run(async () => {
    const admin = await live();
    if (id === admin.id) throw new Error("You cannot delete your own account.");
    const p = await db().get("profiles", { id });
    if (!p) throw new Error("Person not found.");
    const { error } = await adminClient().auth.admin.deleteUser(id);
    if (error) throw new Error(error.message);
    await db().remove("profiles", { id });
    await log(admin.name, "team.deleted", "profile", id, p.email);
    return `${p.email} was removed.`;
  });
}

/* ------------------------------------------------------------------- Roles */

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

export async function saveRole(input: { key?: string; name: string; base: BaseRole; permissions: string[] }) {
  return run(async () => {
    const admin = await live();
    const name = input.name.trim();
    if (!name) throw new Error("Give the role a name.");
    if (!["super_admin", "manager", "developer"].includes(input.base)) throw new Error("Choose what data this role can see.");
    const key = input.key || slug(name);
    if (!key || key in BUILT_IN) throw new Error("Choose a different name. That one is used by a built-in role.");
    const permissions = input.permissions.filter((p) => (ALL_PERMISSIONS as string[]).includes(p));
    const existing = await db().get("roles", { key });
    if (existing) await db().update("roles", { key }, { name, base: input.base, permissions });
    else await db().insert("roles", [{ key, name, base: input.base, permissions, created_at: now() }]);
    await log(admin.name, existing ? "role.updated" : "role.created", "role", null, `${name}: ${permissions.length} permissions`);
    return existing ? "Role saved." : `Role "${name}" created. Assign it to people below.`;
  });
}

export async function deleteRole(key: string) {
  return run(async () => {
    const admin = await live();
    if (key in BUILT_IN) throw new Error("Built-in roles cannot be deleted.");
    if ((await db().count("profiles", { role: key })) > 0) throw new Error("People still have this role. Move them to another role first.");
    await db().remove("roles", { key });
    await log(admin.name, "role.deleted", "role", null, key);
    return "Role deleted.";
  });
}
