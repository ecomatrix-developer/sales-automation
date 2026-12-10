"use client";

import { useState } from "react";
import { Save } from "lucide-react";
import { Field, Spinner, useAction } from "./client";
import { saveIcp } from "@/lib/actions/leadgen";
import type { IcpConfig, IcpProfile } from "@/lib/leadgen/types";

/** A list edited as one item per line. Blank lines are removed on save. */
function Lines({ label, hint, value, onChange, rows = 5 }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void; rows?: number }) {
  return (
    <Field label={label} hint={hint}>
      <textarea className="input" rows={rows} value={value.join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} />
    </Field>
  );
}

export function IcpEditor({ initial, canEdit }: { initial: IcpConfig; canEdit: boolean }) {
  const [icp, setIcp] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const { run, pending } = useAction();
  const set = (patch: Partial<IcpConfig>) => {
    setIcp((x) => ({ ...x, ...patch }));
    setDirty(true);
  };
  const setProfile = (code: string, patch: Partial<IcpProfile>) => set({ profiles: icp.profiles.map((p) => (p.code === code ? { ...p, ...patch } : p)) });

  return (
    <fieldset disabled={!canEdit} className="space-y-4">
      {canEdit && (
        <div className="glass flex items-center gap-3 p-3">
          <button className="btn-primary" disabled={pending || !dirty} onClick={() => run(() => saveIcp(icp), () => setDirty(false))}>{pending ? <Spinner /> : <Save size={14} />} Save changes</button>
          {dirty && <span className="text-xs font-semibold text-amber-700">Unsaved changes</span>}
        </div>
      )}

      <section className="glass grid gap-3 p-4 md:grid-cols-3">
        <h2 className="font-semibold md:col-span-3">Who qualifies</h2>
        <Field label="Strong fit from score" hint="Suggested for Email and LinkedIn."><input className="input" type="number" value={icp.hot} onChange={(e) => set({ hot: Number(e.target.value) })} /></Field>
        <Field label="Possible fit from score" hint="Suggested for LinkedIn only. Lower is parked."><input className="input" type="number" value={icp.warm} onChange={(e) => set({ warm: Number(e.target.value) })} /></Field>
        <Field label="Smallest firm (staff)"><input className="input" type="number" value={icp.min_employees} onChange={(e) => set({ min_employees: Number(e.target.value) })} /></Field>
        <Lines label="Countries" value={icp.countries} onChange={(countries) => set({ countries })} />
        <Lines label="Never contact these roles" value={icp.exclude_titles} onChange={(exclude_titles) => set({ exclude_titles })} />
        <Lines label="Reject firms mentioning" hint="Competitors and the wrong kind of business." value={icp.exclude_keywords} onChange={(exclude_keywords) => set({ exclude_keywords })} />
        <div className="md:col-span-3">
          <Field label="Scoring rules" hint="Written in plain language. The AI scores every result against these.">
            <textarea className="input" rows={13} value={icp.rules} onChange={(e) => set({ rules: e.target.value })} />
          </Field>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Service profiles</h2>
        {icp.profiles.map((p) => (
          <details key={p.code} className="glass p-4">
            <summary className="cursor-pointer font-semibold">{p.code}. {p.name}{!p.enabled && <span className="ml-2 text-xs font-normal text-muted">not selected by default</span>}</summary>
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <label className="flex items-center gap-2 text-sm md:col-span-2 xl:col-span-3"><input type="checkbox" checked={p.enabled} onChange={(e) => setProfile(p.code, { enabled: e.target.checked })} /> Offer this service by default in new searches</label>
              <Lines label="Company types" hint="Searched on Google Maps, LinkedIn and Apollo." value={p.company_types} onChange={(company_types) => setProfile(p.code, { company_types })} />
              <Lines label="Buying roles" hint="Who to find inside a company." value={p.titles} onChange={(titles) => setProfile(p.code, { titles })} />
              <Lines label="Signs of fit" hint="Words on a website or profile." value={p.keywords} onChange={(keywords) => setProfile(p.code, { keywords })} />
              <Lines label="LinkedIn post searches" value={p.post_keywords} onChange={(post_keywords) => setProfile(p.code, { post_keywords })} />
              <div className="md:col-span-1 xl:col-span-2"><Lines label="Blog, news, hiring and tender searches" value={p.web_queries} onChange={(web_queries) => setProfile(p.code, { web_queries })} /></div>
            </div>
          </details>
        ))}
      </section>
    </fieldset>
  );
}
