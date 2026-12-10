"use client";

import { Check, Copy, UserCheck } from "lucide-react";
import { ActionButton } from "./client";
import { Badge } from "./ui";
import { completeTask } from "@/lib/actions/leads";

export interface Task {
  id: string;
  name: string;
  company: string;
  url: string | null;
  type: "invite" | "message" | "wait";
  text: string;
}

/** Daily LinkedIn to-do list for manual mode. */
export function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <div className="glass mb-3 p-4">
      <h2 className="font-semibold">Today&apos;s LinkedIn tasks</h2>
      <p className="mb-3 text-sm text-muted">Manual mode: do each step on LinkedIn yourself, then record it here.</p>
      {!tasks.length && <p className="text-sm text-muted">Nothing to do right now.</p>}
      <ul className="grid gap-2 lg:grid-cols-2">
        {tasks.map((t) => (
          <li key={t.id} className="rounded-xl border border-white bg-white/75 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <b>{t.name}</b><span className="text-muted">{t.company}</span>
              <Badge tone="brand">{t.type === "invite" ? "Send invite" : t.type === "message" ? "Send message" : "Waiting for acceptance"}</Badge>
              {t.url && <a className="ml-auto text-brand-600 underline" href={t.url} target="_blank" rel="noreferrer">Open profile</a>}
            </div>
            {t.text && <p className="mt-2 max-h-28 overflow-y-auto rounded-lg bg-brand-50 p-2 text-xs whitespace-pre-wrap">{t.text}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {t.text && <button className="btn-ghost btn-sm" onClick={() => navigator.clipboard.writeText(t.text)}><Copy size={12} /> Copy</button>}
              {t.type !== "wait" ? (
                <>
                  <ActionButton className="btn-success btn-sm" action={() => completeTask(t.id, "done")}><Check size={12} /> Done</ActionButton>
                  <ActionButton className="btn-ghost btn-sm" action={() => completeTask(t.id, "skip")}>Skip</ActionButton>
                </>
              ) : (
                <>
                  <ActionButton className="btn-primary btn-sm" action={() => completeTask(t.id, "accepted")}><UserCheck size={12} /> Mark accepted</ActionButton>
                  <ActionButton className="btn-ghost btn-sm" action={() => completeTask(t.id, "declined")}>Declined</ActionButton>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
