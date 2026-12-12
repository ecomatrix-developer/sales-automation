"use client";

import { useState } from "react";
import { GitMerge } from "lucide-react";
import { useAction, useConfirm } from "./client";
import { mergeLeads, type DuplicateGroup } from "@/lib/actions/leads";

/** People who look like the same person. Pick the record to keep; the other is folded into it. */
export function Duplicates({ groups }: { groups: DuplicateGroup[] }) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  const ask = useConfirm();
  if (!groups.length) return null;
  return (
    <section className="glass mb-3 p-3">
      <button className="flex w-full items-center gap-2 text-left text-sm font-semibold" onClick={() => setOpen(!open)} aria-expanded={open}>
        <GitMerge size={15} className="text-gold-600" /> {groups.length} possible duplicate{groups.length === 1 ? "" : "s"} <span className="ml-auto text-xs font-normal text-muted">{open ? "Hide" : "Review"}</span>
      </button>
      {open && (
        <ul className="mt-3 space-y-3">
          {groups.map((g) => (
            <li key={g.leads.map((l) => l.id).join()} className="rounded-xl border border-white bg-white/75 p-3 text-sm">
              <p className="mb-2 text-xs text-muted">{g.reason}. Keep one:</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {g.leads.map((keep) => (
                  <div key={keep.id} className="flex items-center gap-2 rounded-lg border border-brand-100 p-2">
                    <span className="min-w-0 flex-1"><b>{keep.name}</b><span className="block truncate text-xs text-muted">{keep.company} · {keep.email ?? "no email"} · added {keep.created_at.slice(0, 10)}</span></span>
                    <button className="btn-ghost btn-sm" disabled={pending}
                      onClick={async () => {
                        if (!(await ask(`Keep ${keep.name} and merge the other record into it? Their messages and history move across.`))) return;
                        for (const other of g.leads.filter((l) => l.id !== keep.id)) await run(() => mergeLeads(keep.id, other.id));
                      }}>Keep this</button>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
