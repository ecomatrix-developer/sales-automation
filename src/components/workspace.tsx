"use client";

import { useState } from "react";
import { Link2, Octagon, Play, RefreshCw, Trash2, UserPlus, Webhook } from "lucide-react";
import { ActionButton, Field, Spinner, useAction } from "./client";
import { addSuppression, connectLinkedin, inviteMember, refreshAccounts, registerWebhooks, removeSuppression, setSending, toggleAccount, updateMember, updateSettings } from "@/lib/actions/workspace";
import type { Profile, Role, Settings, Suppression } from "@/lib/types";

export function AccountActions() {
  const { run, pending } = useAction();
  return (
    <>
      <ActionButton action={refreshAccounts}><RefreshCw size={14} /> Sync accounts</ActionButton>
      <ActionButton action={registerWebhooks} confirm="Register webhooks in Instantly and Unipile? Do this once after deploying."><Webhook size={14} /> Register webhooks</ActionButton>
      <button className="btn-gold" disabled={pending} onClick={() => run(connectLinkedin, (r) => r.data && window.location.assign(r.data))}>{pending ? <Spinner /> : <Link2 size={14} />} Connect LinkedIn</button>
    </>
  );
}

export function AccountToggle({ id, enabled }: { id: string; enabled: boolean }) {
  const { run, pending } = useAction();
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={enabled} disabled={pending} onChange={(e) => run(() => toggleAccount(id, e.target.checked))} /> Use for sending
    </label>
  );
}

export function SuppressionForm() {
  const [kind, setKind] = useState<Suppression["kind"]>("email");
  const [values, setValues] = useState("");
  const [reason, setReason] = useState("client");
  const { run, pending } = useAction();
  return (
    <form className="glass mb-3 grid gap-2 p-4 md:grid-cols-[150px_1fr_180px_auto]" onSubmit={(e) => { e.preventDefault(); run(() => addSuppression(kind, values, reason), () => setValues("")); }}>
      <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Suppression["kind"])} aria-label="Type"><option value="email">Email</option><option value="domain">Company domain</option><option value="linkedin">LinkedIn profile</option></select>
      <input className="input" value={values} onChange={(e) => setValues(e.target.value)} placeholder="One or many, separated by spaces or commas" required />
      <select className="input" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">{["client", "partner", "competitor", "opted out", "bounced", "active discussion", "other"].map((r) => <option key={r}>{r}</option>)}</select>
      <button className="btn-primary" disabled={pending}>Add</button>
    </form>
  );
}

export const RemoveSuppression = ({ id }: { id: string }) => (
  <ActionButton className="btn btn-sm text-red-600" confirm="Allow contacting this again?" action={() => removeSuppression(id)}><Trash2 size={13} /> Remove</ActionButton>
);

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
const SECTIONS: { title: string; fields: [Key, string, "text" | "number" | "bool" | "area" | "select", (string | undefined)?, string[]?][] }[] = [
  { title: "Owner and alerts", fields: [["owner_name", "Owner name", "text"], ["owner_email", "Alert and approval email", "text"], ["alert_all_replies", "Email me for every reply, not only hot leads", "bool"], ["draft_for_inbound", "Draft replies for new inbound messages", "bool"], ["managers_can_approve", "Managers may approve and send replies", "bool"]] },
  { title: "Identity and compliance", fields: [["signature", "Email signature", "area"], ["postal_address", "Postal address (added to every cold email)", "area"], ["booking_link", "Booking link", "text", "Never used in email 1."]] },
  { title: "Sending rules", fields: [["email_daily_limit", "Cold emails per day", "number", "Start at 20; raise after four clean weeks."], ["bounce_threshold", "Auto-pause above bounce rate (%)", "number"], ["max_per_company_week", "People per company per week", "number"], ["window_start", "Window opens", "text"], ["window_end", "Window closes", "text"], ["timezone", "Time zone", "select", undefined, ["America/Detroit", "America/Chicago", "America/Regina", "America/Boise", "America/Creston", "America/Anchorage", "America/Glace_Bay", "America/St_Johns"]]] },
  { title: "LinkedIn", fields: [["linkedin_mode", "Mode", "select", "Manual shows a task list and never acts on LinkedIn.", ["automated", "manual"]], ["linkedin_cap_min", "Invites per day, minimum", "number"], ["linkedin_cap_max", "Invites per day, maximum", "number", "A random number in this range is used each day."], ["linkedin_send_note", "Send the connection note with invites", "bool", "Free accounts allow about five noted invites a month."]] },
  { title: "AI", fields: [["ai_model", "Model", "select", undefined, ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]]] },
];

export function SettingsForm({ initial, canEdit }: { initial: Settings; canEdit: boolean }) {
  const [s, setS] = useState(initial);
  const { run, pending } = useAction();
  const set = (k: Key, v: unknown) => setS((x) => ({ ...x, [k]: v }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => updateSettings(s)); }}>
      <fieldset disabled={!canEdit} className="grid gap-4 xl:grid-cols-2">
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
                  ) : type === "select" ? (
                    <select className="input" value={String(s[key])} onChange={(e) => set(key, e.target.value)}>{options!.map((o) => <option key={o}>{o}</option>)}</select>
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
        <select className="input" name="role" aria-label="Role"><option value="manager">Manager</option><option value="developer">Developer</option><option value="super_admin">Super admin</option></select>
        <button className="btn-primary" disabled={pending}><UserPlus size={14} /> Invite</button>
      </form>
      {link && <p className="mb-3 rounded-lg bg-brand-50 p-2 font-mono text-xs break-all">{link}</p>}
      <ul className="divide-y divide-brand-100 text-sm">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="min-w-0 flex-1"><b>{m.full_name}</b> <span className="text-muted">{m.email}</span></span>
            <select className="input !w-40" value={m.role} disabled={m.id === selfId || pending} onChange={(e) => run(() => updateMember(m.id, { role: e.target.value as Role }))} aria-label={`Role of ${m.full_name}`}>
              <option value="super_admin">Super admin</option><option value="manager">Manager</option><option value="developer">Developer</option>
            </select>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={m.active} disabled={m.id === selfId || pending} onChange={(e) => run(() => updateMember(m.id, { active: e.target.checked }))} /> Active</label>
          </li>
        ))}
        {!members.length && <li className="py-2 text-muted">Team members appear here once Supabase is connected.</li>}
      </ul>
    </section>
  );
}
