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
  { title: "Sending rules", fields: [["email_daily_limit", "Cold emails per day", "number", "Start at 20; raise after four clean weeks."], ["bounce_threshold", "Auto-pause above bounce rate (%)", "number"], ["max_per_company_week", "People per company per week", "number"], ["nurture_days", "Come back to \"not now\" replies after (days)", "number", "They appear in My day on that date."], ["email_after_linkedin_days", "Email starts after a LinkedIn invite (days)", "number", "Spec asks for 3 to 5. Set 0 to start both at once."], ["window_start", "Window opens", "time", "Days are chosen on the Automation page. Times are in the time zone below."], ["window_end", "Window closes", "time"], ["timezone", "Time zone", "select", "India is the default. All times shown in the app are India time.", ZONES]] },
  { title: "Email tracking and Instantly space", fields: [["track_opens", "Count opens", "bool", "Adds an invisible image and sends HTML instead of plain text. This can lower inbox placement, and some mail apps open it on their own."], ["track_clicks", "Count link clicks", "bool", "Rewrites links through a tracking address. This can also lower inbox placement."], ["instantly_cleanup", "Remove finished contacts from Instantly", "bool", "People who replied, hard bounced, unsubscribed or finished the sequence are deleted from Instantly. They stay here, with their numbers."], ["cleanup_after_days", "Keep finished sequences for (days)", "number", "Days after the last email, to leave time for a late reply or click."]] },
  { title: "LinkedIn", fields: [["linkedin_mode", "Mode", "select", "Manual shows a task list and never acts on LinkedIn.", ["automated", "manual"]], ["linkedin_cap_min", "Invites per day, minimum", "number"], ["linkedin_cap_max", "Invites per day, maximum", "number", "A random number in this range is used each day. Above 10 raises the risk of LinkedIn restricting you."], ["linkedin_messages_per_day", "Messages per day", "number", "Recommended: 15 or less."], ["linkedin_gap_min", "Minutes between actions, minimum", "number", "Recommended: 20 or more."], ["linkedin_gap_max", "Minutes between actions, maximum", "number"], ["linkedin_warmup", "Slow start for a new account", "bool", "3 invites a day in week one, 5 in week two."], ["linkedin_auto_stop", "Stop sending if LinkedIn blocks or limits the account", "bool", "Off: it tries again the next day."], ["linkedin_first_message_hours", "Hours between accepting and the first message", "number", "Exactly this long after they accept. 0 sends it at the next run, within about 5 minutes."], ["linkedin_send_note", "Send the connection note with invites", "bool", "Free accounts allow about five noted invites a month."]] },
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
