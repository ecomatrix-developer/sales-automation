import { AccountActions, AccountToggle } from "@/components/workspace";
import { Badge, ChannelSwitch, Empty, PageHeader, parseChannel } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { integrationStatus } from "@/lib/env";

export const metadata = { title: "Accounts" };

const SERVICES = [
  ["supabase", "Supabase", "Database and sign-in"],
  ["instantly", "Instantly", "Email sending and replies"],
  ["unipile", "Unipile", "LinkedIn automation"],
  ["anthropic", "Claude", "Reply drafts, research and lead scoring"],
  ["apify", "Apify", "Lead search and email finding"],
  ["apollo", "Apollo (optional)", "Company and contact database"],
  ["mail", "Alert email", "Approvals and invites"],
  ["webhooks", "Webhook secret", "Incoming events"],
  ["cron", "Scheduler secret", "LinkedIn pacing and sync"],
] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await requireUser();
  const channel = parseChannel((await searchParams).channel);
  const accounts = await db().list("accounts", { channel }, { orderBy: "name" });
  const status = integrationStatus();
  const manage = can(user.role, "integrations.manage");
  return (
    <>
      <PageHeader title="Accounts" description="Mailboxes connected in Instantly and LinkedIn profiles connected through Unipile.">
        <ChannelSwitch channel={channel} path="/accounts" />
        {manage && <AccountActions />}
      </PageHeader>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((a) => (
          <div key={a.id} className="glass p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate font-semibold">{a.name}</h2>
              <Badge tone={a.status === "ok" ? "good" : "bad"}>{a.status === "ok" ? "Connected" : a.status}</Badge>
            </div>
            <p className="mb-3 truncate text-sm text-muted">{a.external_id}</p>
            {channel === "linkedin" && <p className="mb-3 text-sm">Today: <b>{a.invites_today}</b> of {a.daily_cap ?? "–"} invites, <b>{a.messages_today}</b> messages</p>}
            {manage && <AccountToggle id={a.id} enabled={a.enabled} />}
          </div>
        ))}
        {!accounts.length && <div className="glass md:col-span-2 xl:col-span-3"><Empty title="No accounts yet">{channel === "email" ? "Connect mailboxes inside Instantly, then press Sync accounts." : "Press Connect LinkedIn to link a profile through Unipile."}</Empty></div>}
      </div>
      <section className="glass mt-4 p-4">
        <h2 className="mb-3 font-semibold">Integrations</h2>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {SERVICES.map(([key, name, what]) => (
            <li key={key} className="rounded-xl bg-white/60 p-3 text-sm">
              <div className="flex items-center justify-between gap-2"><b>{name}</b><Badge tone={status[key] ? "good" : "warn"}>{status[key] ? "Configured" : "Missing"}</Badge></div>
              <p className="text-xs text-muted">{what}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">Keys are environment variables on the server and are never shown here.</p>
      </section>
    </>
  );
}
