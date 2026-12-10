import { KillSwitch, SettingsForm, Team } from "@/components/workspace";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";

export const metadata = { title: "Settings" };
export const maxDuration = 60;

export default async function Page() {
  const user = await requireUser();
  const settings = await getSettings();
  const manage = can(user.role, "settings.manage");
  const members = can(user.role, "team.manage") ? await db().list("profiles", {}, { orderBy: "created_at" }) : [];
  return (
    <>
      <PageHeader title="Settings" description="Sending rules, compliance, alerts, AI and team access. Every change is logged." />
      {manage && <KillSwitch paused={settings.sending_paused} />}
      <SettingsForm initial={settings} canEdit={manage} />
      {can(user.role, "team.manage") && <Team members={members} selfId={user.id} />}
    </>
  );
}
