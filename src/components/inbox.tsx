"use client";

import { useState } from "react";
import { DraftEditor, Thread } from "./draft-editor";
import { LeadDrawer } from "./lead-drawer";
import { Badge, Empty } from "./ui";
import { ActionButton } from "./client";
import { simulateReply } from "@/lib/actions/replies";
import { LABELS, type Draft, type Message } from "@/lib/types";

export interface InboxItem {
  draft: Draft;
  leadId: string;
  name: string;
  company: string;
  messages: Message[];
}

export function ApprovalQueue({ items, initial, canSend }: { items: InboxItem[]; initial?: string; canSend: boolean }) {
  const [activeId, setActive] = useState(initial);
  const [open, setOpen] = useState<string | null>(null);
  const active = items.find((i) => i.draft.id === activeId) ?? items[0];

  if (!active) return <div className="glass"><Empty title="Nothing waiting">When someone replies or writes in, the AI drafts an answer and it appears here for your approval.</Empty></div>;

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <ul className="glass max-h-72 lg:max-h-[calc(100dvh-13rem)] divide-y divide-brand-100/70 overflow-y-auto">
        {items.map((i) => {
          const last = [...i.messages].reverse().find((m) => m.direction === "inbound");
          return (
            <li key={i.draft.id}>
              <button className={`w-full p-3 text-left ${i.draft.id === active.draft.id ? "bg-white/90" : "hover:bg-white/60"}`} onClick={() => setActive(i.draft.id)}>
                <span className="flex items-center justify-between gap-2">
                  <b className="truncate text-sm">{i.name}</b>
                  <Badge tone={i.draft.sentiment === "positive" ? "good" : i.draft.sentiment === "negative" ? "bad" : "warn"}>{LABELS[i.draft.label]}</Badge>
                </span>
                <span className="block truncate text-xs text-muted">{i.company}</span>
                <span className="mt-1 line-clamp-2 text-xs">{last?.body}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="glass min-w-0 space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">{active.name}</h2>
            <p className="text-sm text-muted">{active.company}</p>
          </div>
          <button className="btn-ghost btn-sm" onClick={() => setOpen(active.leadId)}>Open full record</button>
        </div>
        <div className="max-h-80 overflow-y-auto"><Thread messages={active.messages} /></div>
        <DraftEditor key={`${active.draft.id}-${active.draft.history.length}`} draft={active.draft} canSend={canSend} />
      </div>
      {open && <LeadDrawer leadId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function SimulateReply({ leadId, channel }: { leadId: string; channel: "email" | "linkedin" }) {
  return (
    <ActionButton className="btn-ghost" action={() => simulateReply(leadId, channel, "This sounds interesting. How would a pilot project work, and when could you start?")}>
      Simulate an incoming reply
    </ActionButton>
  );
}
