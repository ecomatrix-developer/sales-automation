"use client";

import { useState } from "react";
import { Octagon, Play, UserPlus } from "lucide-react";
import { ActionButton, Field, Spinner, useAction } from "./client";
import { Select, TimeSelect } from "./select";
import { inviteMember, setSending, updateMember, updateSettings } from "@/lib/actions/workspace";
import { ZONES, zoneLabel } from "@/lib/schedule";
import type { Profile, Role, Settings } from "@/lib/types";

export function KillSwitch({ paused }: { paused: boolean }) {
  return (
    <div className={`glass mb-4 flex flex-wrap items-center gap-3 p-4 ${paused ? "!bg-amber-50/80" : ""}`}>
      <div className="mr-auto">
        <h2 className="font-semibold">{paused ? "All sending is paused" : "Sending is on"}</h2>
        <p className="text-sm text-muted">The kill switch stops LinkedIn actions and replies at once and pauses every Instantly campaign.</p>
      </div>
      {paused ? (
        <ActionButton className="btn-success" confirm="Turn sending on?" action={() => setSending(false)}><Play size={14} /> Turn sending on</ActionButton>
      ) : (
        <ActionButton className="btn bg-red-600 text-white hover:bg-red-700" confirm="Stop all sending now?" action={() => setSending(true)}><Octagon size={14} /> Stop all sending</ActionButton>
      )}
    </div>
  );
}

type Key = keyof Settings;
const SECTIONS: { title: string; fields: [Key, string, "text" | "number" | "bool" | "area" | "select" | "time", (string | undefined)?, string[]?][] }[] = [
  { title: "Owner and alerts", fields: [["owner_name", "Owner name", "text"], ["owner_email", "Alert and approval email", "text"], ["alert_all_replies", "Email me for every reply, not only hot leads", "bool"], ["draft_for_inbound", "Draft replies for new inbound messages", "bool"], ["managers_can_approve", "Managers may approve and send replies", "bool"]] },
  { title: "Sending rules", fields: [["email_daily_limit", "Cold emails per day", "number", "Start at 20; raise after four clean weeks."], ["bounce_threshold", "Auto-pause above bounce rate (%)", "number"], ["max_per_company_week", "People per company per week", "number"], ["window_start", "Window opens", "time", "Days are chosen on the Automation page."], ["window_end", "Window closes", "time"], ["timezone", "Time zone", "select", "Use the time zone of the people you are writing to.", ZONES]] },
  { title: "LinkedIn", fields: [["linkedin_mode", "Mode", "select", "Manual shows a task list and never acts on LinkedIn.", ["automated", "manual"]], ["linkedin_cap_min", "Invites per day, minimum", "number"], ["linkedin_cap_max", "Invites per day, maximum", "number", "A random number in this range is used each day. Above 10 raises the risk of LinkedIn restricting you."], ["linkedin_messages_per_day", "Messages per day", "number", "Recommended: 15 or less."], ["linkedin_gap_min", "Minutes between actions, minimum", "number", "Recommended: 20 or more."], ["linkedin_gap_max", "Minutes between actions, maximum", "number"], ["linkedin_warmup", "Slow start for a new account", "bool", "3 invites a day in week one, 5 in week two."], ["linkedin_auto_stop", "Stop sending if LinkedIn blocks or limits the account", "bool", "Off: it tries again the next day."], ["linkedin_send_note", "Send the connection note with invites", "bool", "Free accounts allow about five noted invites a month."]] },
  { title: "AI", fields: [["ai_model", "Model", "select", undefined, ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]]] },
];

export function SettingsForm({ initial, canEdit }: { initial: Settings; canEdit: boolean }) {
  const [s, setS] = useState(initial);
  const { run, pending } = useAction();
  const set = (k: Key, v: unknown) => setS((x) => ({ ...x, [k]: v }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => updateSettings(s)); }}>
      <fieldset data-tour="settings" disabled={!canEdit} className="grid gap-4 xl:grid-cols-2">
        {SECTIONS.map((section) => (
          <section key={section.title} className="glass space-y-3 p-4">
            <h2 className="font-semibold">{section.title}</h2>
            {section.fields.map(([key, label, type, hint, options]) =>
              type === "bool" ? (
                <label key={key} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={Boolean(s[key])} onChange={(e) => set(key, e.target.checked)} />
                  <span>{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
                </label>
              ) : (
                <Field key={key} label={label} hint={hint}>
                  {type === "area" ? (
                    <textarea className="input" rows={4} value={String(s[key])} onChange={(e) => set(key, e.target.value)} />
                  ) : type === "time" ? (
                    <TimeSelect value={String(s[key])} onChange={(v) => set(key, v)} />
                  ) : type === "select" ? (
                    <Select className="input" value={String(s[key])} onChange={(e) => set(key, e.target.value)}>{options!.map((o) => <option key={o} value={o}>{key === "timezone" ? zoneLabel(o) : o}</option>)}</Select>
                  ) : (
                    <input className="input" type={type} value={String(s[key])} onChange={(e) => set(key, type === "number" ? Number(e.target.value) : e.target.value)} />
                  )}
                </Field>
              ),
            )}
          </section>
        ))}
      </fieldset>
      {canEdit && <button className="btn-primary mt-4" disabled={pending}>{pending && <Spinner />} Save settings</button>}
    </form>
  );
}

export function Team({ members, selfId }: { members: Profile[]; selfId: string }) {
  const [link, setLink] = useState("");
  const { run, pending } = useAction();
  return (
    <section className="glass mt-4 p-4">
      <h2 className="mb-3 font-semibold">Team and roles</h2>
      <form className="mb-3 grid gap-2 md:grid-cols-[1fr_1fr_160px_auto]" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const el = e.currentTarget; run(() => inviteMember(String(f.get("email")), String(f.get("name")), f.get("role") as Role), (r) => { setLink(r.data ?? ""); el.reset(); }); }}>
        <input className="input" name="name" placeholder="Full name" required />
        <input className="input" name="email" type="email" placeholder="Work email" required />
        <Select className="input" name="role" aria-label="Role"><option value="manager">Manager</option><option value="developer">Developer</option><option value="super_admin">Super admin</option></Select>
        <button className="btn-primary" disabled={pending}><UserPlus size={14} /> Invite</button>
      </form>
      {link && <p className="mb-3 rounded-lg bg-brand-50 p-2 font-mono text-xs break-all">{link}</p>}
      <ul className="divide-y divide-brand-100 text-sm">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="min-w-0 flex-1"><b>{m.full_name}</b> <span className="text-muted">{m.email}</span></span>
            <Select className="input !w-40" value={m.role} disabled={m.id === selfId || pending} onChange={(e) => run(() => updateMember(m.id, { role: e.target.value as Role }))} aria-label={`Role of ${m.full_name}`}>
              <option value="super_admin">Super admin</option><option value="manager">Manager</option><option value="developer">Developer</option>
            </Select>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={m.active} disabled={m.id === selfId || pending} onChange={(e) => run(() => updateMember(m.id, { active: e.target.checked }))} /> Active</label>
          </li>
        ))}
        {!members.length && <li className="py-2 text-muted">Team members appear here once Supabase is connected.</li>}
      </ul>
    </section>
  );
}
