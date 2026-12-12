import Link from "next/link";
import { KillSwitch, SettingsForm } from "@/components/workspace";
import { PageHeader } from "@/components/ui";
import { can, requirePageAccess } from "@/lib/auth";
import { getSettings } from "@/lib/core";

export const metadata = { title: "Settings" };
export const maxDuration = 60;

export default async function Page() {
  const user = await requirePageAccess("settings.manage");
  const settings = await getSettings();
  const manage = can(user, "settings.manage");
  return (
    <>
      <PageHeader title="Settings" description="Sending rules, alerts, AI and team access. Every change is logged." />
      {manage && <KillSwitch paused={settings.sending_paused} />}
      <SettingsForm initial={settings} canEdit={manage} />
      {can(user, "team.manage") && <p className="mt-4 text-sm text-muted">People and roles now have their own page: <Link className="font-semibold text-brand-700 underline" href="/team">Team and roles</Link>.</p>}
    </>
  );
}
