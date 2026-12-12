import { TeamAdmin } from "@/components/team";
import { PageHeader } from "@/components/ui";
import { ALL_PERMISSIONS, BUILT_IN, PERMISSION_LABELS, requirePageAccess } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Team and roles" };

export default async function Page() {
  const user = await requirePageAccess("team.manage");
  const [members, custom] = await Promise.all([db().list("profiles", {}, { orderBy: "created_at" }), db().list("roles", {}, { orderBy: "created_at" })]);
  const roles = [
    ...Object.entries(BUILT_IN).map(([key, r]) => ({ key, name: r.name, base: r.base, permissions: r.permissions as string[], builtIn: true })),
    ...custom.map((r) => ({ key: r.key, name: r.name, base: r.base, permissions: r.permissions, builtIn: false })),
  ];
  return (
    <>
      <PageHeader title="Team and roles" description="Create people, give them a role, and decide what each role can do. Every change is logged." />
      <TeamAdmin
        selfId={user.id}
        roles={roles}
        members={members.map((m) => ({ id: m.id, email: m.email, name: m.full_name, role: m.role, active: m.active }))}
        permissions={ALL_PERMISSIONS.map((p) => ({ key: p, label: PERMISSION_LABELS[p] }))}
      />
    </>
  );
}
