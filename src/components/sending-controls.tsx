"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { CircleAlert, CircleCheck, Octagon, Play, RefreshCw, SlidersHorizontal } from "lucide-react";
import { ActionButton, Field, Modal, Spinner, useAction } from "./client";
import { Select, TimeSelect } from "./select";
import { runNow, setSending, updateSettings } from "@/lib/actions/workspace";
import { DAYS, ZONES, zoneLabel } from "@/lib/schedule";
import type { Blocker } from "@/lib/services/readiness";
import type { Channel, Settings } from "@/lib/types";

/** The strip above the board: whether anything can go out, why not, and the switches that change it. */
export function SendingControls({ channel, settings, windowOpen, nextOpening, blockers, canManage, canRun }: {
  channel: Channel; settings: Settings; windowOpen: boolean; nextOpening: string | null; blockers: Blocker[]; canManage: boolean; canRun: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const close = useCallback(() => setEditing(false), []);
  const ok = blockers.length === 0;
  const days = settings.send_days.slice().sort().map((d) => DAYS[d]).join(", ") || "no days";

  return (
    <section data-tour="sending-controls" className={`glass mb-3 p-4 ${ok ? "" : "!bg-amber-50/70"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h2 className="flex items-center gap-2 font-semibold">
            {ok ? <CircleCheck size={18} className="text-emerald-600" /> : <CircleAlert size={18} className="text-amber-600" />}
            {ok ? (windowOpen ? "Ready: started cards are being processed" : `Ready: started cards go out from ${nextOpening}`) : "Started cards will not go out yet"}
          </h2>
          <p className="text-sm text-muted">
            {days}, {settings.window_start} to {settings.window_end} {zoneLabel(settings.timezone)} ·{" "}
            {channel === "email" ? `up to ${settings.email_daily_limit} cold emails a day` : `${settings.linkedin_cap_min} to ${settings.linkedin_cap_max} invites a day, one action every ${settings.linkedin_gap_min} to ${settings.linkedin_gap_max} minutes`}
          </p>
        </div>
        {canManage && (settings.sending_paused ? (
          <ActionButton className="btn-success" confirm="Turn sending on? Cards already started will begin to go out." action={() => setSending(false)}><Play size={14} /> Turn sending on</ActionButton>
        ) : (
          <ActionButton className="btn-danger" confirm="Stop all sending now, on both channels?" action={() => setSending(true)}><Octagon size={14} /> Stop all sending</ActionButton>
        ))}
        {canRun && <ActionButton action={runNow}><RefreshCw size={14} /> Check now</ActionButton>}
        {canManage && <button className="btn-ghost" onClick={() => setEditing(true)}><SlidersHorizontal size={14} /> Schedule and limits</button>}
      </div>
      {blockers.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-amber-200/70 pt-3 text-sm text-amber-900">
          {blockers.map((b) => (
            <li key={b.text}>• {b.text} {b.href && <Link className="font-semibold underline" href={b.href}>{b.link}</Link>}</li>
          ))}
        </ul>
      )}
      {editing && <ScheduleForm channel={channel} initial={settings} onClose={close} />}
    </section>
  );
}

function ScheduleForm({ channel, initial, onClose }: { channel: Channel; initial: Settings; onClose: () => void }) {
  const [s, setS] = useState(initial);
  const { run, pending } = useAction();
  const set = (patch: Partial<Settings>) => setS((x) => ({ ...x, ...patch }));
  const { send_days, window_start, window_end, timezone, email_daily_limit, linkedin_mode, linkedin_cap_min, linkedin_cap_max, linkedin_send_note } = s;
  const patch = { send_days, window_start, window_end, timezone, email_daily_limit, linkedin_mode, linkedin_cap_min, linkedin_cap_max, linkedin_send_note };

  return (
    <Modal title="Schedule and limits" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => updateSettings(patch), onClose); }}>
        <fieldset>
          <legend className="label">Send on these days</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((label, day) => (
              <label key={label} className={`btn btn-sm cursor-pointer ${send_days.includes(day) ? "bg-brand-600 text-white" : "border border-brand-200 bg-white/60 text-brand-700"}`}>
                <input type="checkbox" className="sr-only" checked={send_days.includes(day)} onChange={(e) => set({ send_days: e.target.checked ? [...send_days, day] : send_days.filter((d) => d !== day) })} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From"><TimeSelect value={window_start} onChange={(v) => set({ window_start: v })} /></Field>
          <Field label="Until"><TimeSelect value={window_end} onChange={(v) => set({ window_end: v })} /></Field>
        </div>
        <Field label="Time zone" hint="Use the time zone of the people you are writing to.">
          <Select className="input" value={timezone} onChange={(e) => set({ timezone: e.target.value })}>{ZONES.map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}</Select>
        </Field>
        {channel === "email" ? (
          <Field label="Cold emails per day" hint="Start at 20 and raise it after a few clean weeks.">
            <input className="input" type="number" min={1} max={100} value={email_daily_limit} onChange={(e) => set({ email_daily_limit: Number(e.target.value) })} />
          </Field>
        ) : (
          <>
            <Field label="Mode" hint="Manual never acts on LinkedIn; it gives you a task list instead.">
              <Select className="input" value={linkedin_mode} onChange={(e) => set({ linkedin_mode: e.target.value as Settings["linkedin_mode"] })}>
                <option value="automated">Automated</option><option value="manual">Manual</option>
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Invites per day, from"><input className="input" type="number" min={1} max={50} value={linkedin_cap_min} onChange={(e) => set({ linkedin_cap_min: Number(e.target.value) })} /></Field>
              <Field label="to"><input className="input" type="number" min={1} max={50} value={linkedin_cap_max} onChange={(e) => set({ linkedin_cap_max: Number(e.target.value) })} /></Field>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={linkedin_send_note} onChange={(e) => set({ linkedin_send_note: e.target.checked })} />
              <span>Send a note with the invitation<span className="block text-xs text-muted">Free LinkedIn accounts allow only about five noted invitations a month.</span></span>
            </label>
          </>
        )}
        <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Save</button>
      </form>
    </Modal>
  );
}
