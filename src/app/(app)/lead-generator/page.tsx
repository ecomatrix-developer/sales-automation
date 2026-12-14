import Link from "next/link";
import { Plus, SlidersHorizontal } from "lucide-react";
import { LeadCosts } from "@/components/lead-costs";
import { RunResults } from "@/components/run-results";
import { SearchBuilder } from "@/components/search-builder";
import { Empty, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { money, runCost } from "@/lib/leadgen/cost";
import { refreshCosts } from "@/lib/leadgen/engine";
import { apolloSearchAllowed } from "@/lib/leadgen/providers";
import { db } from "@/lib/db";
import { integrationStatus, isDemo } from "@/lib/env";

export const metadata = { title: "Lead generator" };
export const maxDuration = 60;

export default async function Page({ searchParams }: { searchParams: Promise<{ run?: string; new?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  if (!can(user, "leads.bulk"))
    return (
      <>
        <PageHeader title="Lead generator" />
        <div className="glass"><Empty title="Super admin only">Bulk lead generation and export are limited to super admins.</Empty></div>
      </>
    );

  const runs = await db().list("lead_runs", {}, { orderBy: "created_at", desc: true, limit: 12 });
  const picked = params.new ? null : params.run ? await db().get("lead_runs", { id: params.run }) : runs[0] ?? null;
  const run = picked && (await refreshCosts(picked));
  const status = integrationStatus();
  const connected = { none: true, apify: isDemo || status.apify, apollo: isDemo || (await apolloSearchAllowed()), instantly: isDemo || status.instantly };

  return (
    <>
      <PageHeader title="Lead generator" description="Find companies and people, score them against your ideal customer profile, then choose who goes to Email or LinkedIn.">
        <Link className="btn-ghost" href="/icp"><SlidersHorizontal size={14} /> Ideal customer</Link>
        <Link className="btn-primary" href="/lead-generator?new=1"><Plus size={14} /> New search</Link>
      </PageHeader>

      <LeadCosts />

      {runs.length > 0 && (
        <nav className="mb-3 flex gap-2 overflow-x-auto pb-1" aria-label="Recent searches">
          {runs.map((r) => (
            <Link key={r.id} href={`/lead-generator?run=${r.id}`} aria-current={r.id === run?.id ? "page" : undefined}
              className={`btn btn-sm shrink-0 ${r.id === run?.id ? "bg-brand-600 text-white" : "border border-brand-200 bg-white/60 text-brand-700"}`}>
              <span className={`h-2 w-2 rounded-full ${r.status === "running" ? "animate-pulse bg-gold-500" : r.status === "done" ? "bg-emerald-500" : "bg-slate-400"}`} />
              <span className="max-w-56 truncate">{r.name}</span>
              <span className="opacity-70">{money(runCost(r).total)}</span>
            </Link>
          ))}
        </nav>
      )}

      {run ? (
        <RunResults
          key={run.id}
          run={run}
          rows={await db().list("prospects", { run_id: run.id })}
          campaigns={(await db().list("campaigns", {}, { orderBy: "code" })).map(({ id, code, name }) => ({ id, code, name }))}
        />
      ) : (
        <SearchBuilder icp={(await getSettings()).icp} connected={connected} />
      )}
    </>
  );
}
