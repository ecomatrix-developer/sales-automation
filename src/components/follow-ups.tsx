"use client";

import { useState } from "react";
import { LeadDrawer } from "./lead-drawer";
import { useAction } from "./client";
import { Badge } from "./ui";
import { setFollowUp } from "@/lib/actions/leads";

export interface FollowUp { id: string; name: string; company: string; note: string; due: string; overdue: boolean }

/** Follow-ups that have come due: nurture reminders, out-of-office returns, calls and meetings you planned. */
export function FollowUps({ items, canEdit }: { items: FollowUp[]; canEdit: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const { run, pending } = useAction();
  return (
    <>
      <ul className="space-y-2">
        {items.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-white bg-white/75 p-3 text-sm">
            <button className="text-left" onClick={() => setOpen(f.id)}><b className="text-brand-700 hover:underline">{f.name}</b> <span className="text-muted">{f.company}</span></button>
            <Badge tone={f.overdue ? "bad" : "warn"}>{f.overdue ? `Overdue · ${f.due}` : `Due ${f.due}`}</Badge>
            <span className="min-w-0 flex-1 basis-60 text-muted">{f.note}</span>
            {canEdit && (
              <span className="flex gap-1.5">
                <button className="btn-ghost btn-sm" disabled={pending} onClick={() => run(() => setFollowUp(f.id, "done"))}>Done</button>
                <button className="btn-ghost btn-sm" disabled={pending} onClick={() => run(() => setFollowUp(f.id, { snoozeDays: 3 }))}>3 days</button>
                <button className="btn-ghost btn-sm" disabled={pending} onClick={() => run(() => setFollowUp(f.id, { snoozeDays: 7 }))}>A week</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {open && <LeadDrawer leadId={open} initialTab="activity" onClose={() => setOpen(null)} />}
    </>
  );
}
