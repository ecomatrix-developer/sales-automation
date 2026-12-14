"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Radar, Sparkles } from "lucide-react";
import { Field, Spinner, useAction } from "./client";
import { Badge } from "./ui";
import { startSearch, suggestSearch } from "@/lib/actions/leadgen";
import { SOURCES, type IcpConfig, type RunConfig, type SourceId } from "@/lib/leadgen/types";

const list = (text: string) => text.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

export function SearchBuilder({ icp, connected }: { icp: IcpConfig; connected: Record<"apify" | "apollo" | "instantly" | "none", boolean> }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const enabled = icp.profiles.filter((p) => p.enabled);
  const [ask, setAsk] = useState("");
  const [name, setName] = useState("");
  const [services, setServices] = useState<string[]>(enabled.slice(0, 1).map((p) => p.code));
  const [sources, setSources] = useState<SourceId[]>((["linkedin_posts", "linkedin_companies", "google_maps"] as const).filter(() => connected.apify));
  const [countries, setCountries] = useState<string[]>(icp.countries);
  const [text, setText] = useState({ regions: "", keywords: "", titles: "", urls: "" });
  const [n, setN] = useState({ limit: 50, contacts_per_company: 3, budget_usd: 2 });
  const [opts, setOpts] = useState({ expand_companies: true, find_emails: true, verify_emails: true, include_commenters: false });

  const toggle = <T,>(items: T[], item: T) => (items.includes(item) ? items.filter((x) => x !== item) : [...items, item]);
  const titleHint = [...new Set(icp.profiles.filter((p) => services.includes(p.code)).flatMap((p) => p.titles))].slice(0, 6).join(", ");

  const plan = () =>
    run(() => suggestSearch(ask), (r) => {
      const p = r.data!;
      setName(p.name);
      if (p.services.length) setServices(p.services.filter((c) => icp.profiles.some((x) => x.code === c)));
      if (p.sources.length) setSources(p.sources);
      if (p.countries.length) setCountries(p.countries.filter((c) => icp.countries.includes(c)));
      setText((t) => ({ ...t, regions: p.regions.join(", "), keywords: p.keywords.join(", "), titles: p.titles.join(", ") }));
    });

  const start = () => {
    const config: RunConfig = {
      services, sources, countries, regions: list(text.regions), keywords: list(text.keywords), titles: list(text.titles), urls: list(text.urls), ...n, ...opts,
    };
    const fallback = icp.profiles.filter((p) => services.includes(p.code)).map((p) => p.name).join(", ");
    run(() => startSearch(name || [fallback, text.regions].filter(Boolean).join(" · "), config), (r) => router.push(`/lead-generator?run=${r.data}`));
  };

  return (
    <div className="space-y-4">
      <section className="glass p-4">
        <label className="label" htmlFor="ask">Describe who you want, and the form fills itself in (optional)</label>
        <div className="flex flex-wrap gap-2">
          <input id="ask" className="input min-w-64 flex-1" value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && plan()} placeholder="Geothermal designers in Ontario and British Columbia" />
          <button className="btn-ghost" disabled={pending || !ask.trim()} onClick={plan}>{pending ? <Spinner /> : <Sparkles size={14} />} Fill the form</button>
        </div>
      </section>

      <section className="glass p-4">
        <h2 className="mb-2 font-semibold">1. Which services are you selling?</h2>
        <div className="flex flex-wrap gap-2">
          {icp.profiles.map((p) => (
            <button key={p.code} type="button" aria-pressed={services.includes(p.code)} onClick={() => setServices(toggle(services, p.code))}
              className={`btn btn-sm ${services.includes(p.code) ? "bg-brand-600 text-white" : "border border-brand-200 bg-white/60 text-brand-700"}`}>
              {p.code}. {p.name}
            </button>
          ))}
        </div>
      </section>

      <section className="glass p-4">
        <h2 className="mb-2 font-semibold">2. Where should we look?</h2>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {SOURCES.map((s) => {
            const ready = connected[s.needs];
            const on = sources.includes(s.id);
            return (
              <label key={s.id} className={`flex gap-2.5 rounded-xl border p-3 text-sm ${on ? "border-brand-500 bg-white" : "border-white bg-white/50"} ${ready ? "cursor-pointer" : "opacity-60"}`}>
                <input type="checkbox" className="mt-0.5 shrink-0" checked={on} disabled={!ready} onChange={() => setSources(toggle(sources, s.id))} />
                <span>
                  <span className="flex flex-wrap items-center gap-1.5 font-semibold">{s.label} {!ready && <Badge tone="warn">{s.needs === "apollo" ? "needs paid Apollo plan" : `needs ${s.needs} key`}</Badge>}</span>
                  <span className="block text-xs text-muted">{s.finds}</span>
                  <span className="mt-1 block text-xs text-gold-700">{s.cost}</span>
                </span>
              </label>
            );
          })}
        </div>
        {sources.includes("urls") && (
          <div className="mt-3">
            <Field label="Links, one per line" hint="LinkedIn profiles or company pages, company websites, blog posts, news or award articles.">
              <textarea className="input" rows={4} value={text.urls} onChange={(e) => setText({ ...text, urls: e.target.value })} placeholder={"https://www.linkedin.com/in/…\nhttps://company.com/team"} />
            </Field>
          </div>
        )}
      </section>

      <section className="glass grid gap-3 p-4 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">3. Narrow it down</h2>
        <div className="md:col-span-2">
          <span className="label">Countries</span>
          <div className="flex flex-wrap gap-3 text-sm">
            {icp.countries.map((c) => (
              <label key={c} className="flex items-center gap-1.5"><input type="checkbox" checked={countries.includes(c)} onChange={() => setCountries(toggle(countries, c))} /> {c}</label>
            ))}
          </div>
        </div>
        <Field label="Cities, provinces or states" hint="Comma separated. Leave empty for the whole country."><input className="input" value={text.regions} onChange={(e) => setText({ ...text, regions: e.target.value })} placeholder="Ontario, Vancouver" /></Field>
        <Field label="Extra keywords" hint="Added to the keywords from your ideal customer profile."><input className="input" value={text.keywords} onChange={(e) => setText({ ...text, keywords: e.target.value })} placeholder="long-term care" /></Field>
        <Field label="Job titles" hint={`Empty uses your profile: ${titleHint}…`}><input className="input" value={text.titles} onChange={(e) => setText({ ...text, titles: e.target.value })} /></Field>
        <Field label="Search name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Named automatically if empty" /></Field>
      </section>

      <section className="glass p-4">
        <h2 className="mb-3 font-semibold">4. How much, and what to collect</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Results per source"><input className="input" type="number" min={5} max={500} value={n.limit} onChange={(e) => setN({ ...n, limit: Number(e.target.value) })} /></Field>
          <Field label="People per company"><input className="input" type="number" min={1} max={5} value={n.contacts_per_company} onChange={(e) => setN({ ...n, contacts_per_company: Number(e.target.value) })} /></Field>
          <Field label="Apify spending limit (USD)" hint="The search stops paying at this amount."><input className="input" type="number" min={0.5} max={100} step={0.5} value={n.budget_usd} onChange={(e) => setN({ ...n, budget_usd: Number(e.target.value) })} /></Field>
        </div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {([
            ["expand_companies", "Find decision makers inside companies that fit"],
            ["find_emails", "Find work emails for people who fit"],
            ["verify_emails", "Verify emails before they can be used"],
            ["include_commenters", "Also collect people who comment on matching posts"],
          ] as const).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={opts[key]} onChange={(e) => setOpts({ ...opts, [key]: e.target.checked })} /> {label}</label>
          ))}
        </div>
        <button className="btn-gold mt-4" disabled={pending || !sources.length || !services.length || !countries.length} onClick={start}>
          {pending ? <Spinner /> : <Radar size={15} />} Start search
        </button>
        <p className="mt-2 text-xs text-muted">Nothing is contacted. Results are scored against your ideal customer profile and wait for you to choose.</p>
      </section>
    </div>
  );
}
