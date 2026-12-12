import { ensurePublicUrl } from "@/lib/core";
import { AccountActions, LinkedinControls, MailboxControls } from "@/components/accounts";
import { Badge, ChannelSwitch, Empty, PageHeader, parseChannel } from "@/components/ui";
import { can, requirePageAccess } from "@/lib/auth";
import { db } from "@/lib/db";
import { env, integrationStatus, isDemo } from "@/lib/env";
import { instantly, type InstantlyAccount } from "@/lib/integrations/instantly";
import { mailboxesWithReplyAccess } from "@/lib/services/mailbox-smtp";
import { domainHealth } from "@/lib/services/domain-health";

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

export default async function Page({ searchParams }: { searchParams: Promise<{ channel?: string; connected?: string; error?: string }> }) {
  const user = await requirePageAccess("integrations.manage");
  await ensurePublicUrl();
  const query = await searchParams;
  const channel = parseChannel(query.channel);
  const accounts = await db().list("accounts", { channel }, { orderBy: "name" });
  const status = integrationStatus();
  const manage = can(user, "integrations.manage");
  const replyReady = channel === "email" && !isDemo ? await mailboxesWithReplyAccess().catch(() => []) : [];
  // Warmup and daily limit change inside Instantly, so they are read live.
  let live: InstantlyAccount[] = [];
  let liveError = "";
  if (channel === "email" && !isDemo && status.instantly) {
    try {
      live = (await instantly.listAccounts()).items ?? [];
    } catch (e) {
      liveError = (e as Error).message;
    }
  }
  // Mail records for each sending domain, checked live.
  const domains = channel === "email" && !isDemo ? [...new Set(accounts.map((a) => a.external_id.split("@")[1]?.toLowerCase()).filter(Boolean))] : [];
  const health = await Promise.all(domains.map((d) => domainHealth(d).catch(() => null)));
  return (
    <>
      <PageHeader title="Accounts" description="Connect and manage your sending mailboxes and LinkedIn profiles.">
        <ChannelSwitch channel={channel} path="/accounts" />
        {manage && <div data-tour="account-actions" className="flex flex-wrap gap-2"><AccountActions channel={channel} publicUrl={env.appUrl.startsWith("https://")} /></div>}
      </PageHeader>
      {query.connected && <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-900">LinkedIn account connected.</p>}
      {query.error && <p className="mb-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm text-red-900">LinkedIn was not connected ({query.error.slice(0, 80)}). Please try again.</p>}
      {health.some(Boolean) && (
        <section className="glass mb-3 p-4">
          <h2 className="mb-1 font-semibold">Before you send: mail records</h2>
          <p className="mb-2 text-xs text-muted">SPF, DKIM and DMARC decide whether cold email reaches the inbox. Fix any red item at your domain host before launching a campaign.</p>
          <ul className="space-y-1.5 text-sm">
            {health.filter(Boolean).map((h) => (
              <li key={h!.domain} className="flex flex-wrap items-center gap-2">
                <b className="min-w-40">{h!.domain}</b>
                {h!.managed ? <Badge tone="plain">Managed by the mail provider</Badge> : (
                  <>
                    <Badge tone={h!.spf ? "good" : "bad"}>SPF {h!.spf ? "found" : "missing"}</Badge>
                    <Badge tone={h!.dkim ? "good" : "warn"}>DKIM {h!.dkim ? "found" : "not found"}</Badge>
                    <Badge tone={h!.dmarc ? "good" : "bad"}>DMARC {h!.dmarc ? `found${h!.dmarcPolicy ? ` (${h!.dmarcPolicy})` : ""}` : "missing"}</Badge>
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">DKIM uses a selector name we may not guess, so &ldquo;not found&rdquo; is a prompt to check, not proof. Also add the domain to <a className="underline" href="https://postmaster.google.com" target="_blank" rel="noreferrer">Google Postmaster Tools</a> and keep warm-up running about a week before the first campaign.</p>
        </section>
      )}
      {liveError && <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">Could not read Instantly right now: {liveError}</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((a) => {
          const box = live.find((m) => m.email === a.external_id);
          const warming = box?.warmup_status === 1;
          return (
            <div key={a.id} className="glass p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="truncate font-semibold">{a.name}</h2>
                <Badge tone={a.status === "ok" ? "good" : a.status === "paused" ? "warn" : "bad"}>{a.status === "ok" ? "Connected" : a.status}</Badge>
              </div>
              <p className="mb-3 truncate text-sm text-muted">{a.external_id}</p>
              {channel === "linkedin" && <p className="mb-3 text-sm">Today: <b>{a.invites_today}</b> of {a.daily_cap ?? "–"} invites, <b>{a.messages_today}</b> messages</p>}
              {box && <p className="mb-2 text-sm">Warmup: <b>{warming ? "running" : "off"}</b>{box.stat_warmup_score != null && <>, health score <b>{box.stat_warmup_score}</b></>}</p>}
              {manage && (channel === "linkedin" ? <LinkedinControls account={a} /> : <MailboxControls account={a} warming={warming} limit={box?.daily_limit ?? null} canReply={replyReady.includes(a.external_id.toLowerCase())} />)}
            </div>
          );
        })}
        {!accounts.length && <div className="glass md:col-span-2 xl:col-span-3"><Empty title="No accounts yet">{channel === "email" ? "Press Add mailbox, or Sync accounts if one is already connected." : "Press Connect LinkedIn and sign in."}</Empty></div>}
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
