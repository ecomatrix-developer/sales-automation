"use client";

import { useState } from "react";
import { Play, X } from "lucide-react";
import { Spinner, useAction } from "./client";
import { LeadDrawer } from "./lead-drawer";
import { Badge, scoreTone } from "./ui";
import { moveCard, removeFromBoard, startCards } from "@/lib/actions/leads";
import { stagesFor, type Channel, type Stage } from "@/lib/types";

export interface KanbanCard {
  id: string;
  leadId: string;
  name: string;
  title: string;
  company: string;
  campaign: string;
  campaignId: string | null;
  stage: Stage;
  note: string;
  last: string;
  score: number | null;
  hasDraft: boolean;
  error: string | null;
}

export function Kanban({ cards, channel, campaigns, canStart }: { cards: KanbanCard[]; channel: Channel; campaigns: { id: string; code: string; name: string }[]; canStart: boolean }) {
  const [campaign, setCampaign] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const { run, pending } = useAction();

  const shown = cards.filter((c) => (!campaign || c.campaignId === campaign) && (!query || `${c.name} ${c.company}`.toLowerCase().includes(query.toLowerCase())));
  const ready = shown.filter((c) => c.stage === "ready");
  const selected = ready.filter((c) => picked.has(c.id)).map((c) => c.id);

  const start = (ids: string[]) =>
    window.confirm(`Start ${channel === "email" ? "email" : "LinkedIn"} outreach for ${ids.length} lead(s)?`) && run(() => startCards(ids), () => setPicked(new Set()));

  function drop(stage: Stage, id: string) {
    setOver(null);
    const card = cards.find((c) => c.id === id);
    if (!card || card.stage === stage) return;
    if (card.stage === "ready" && stage === "started") return void start([id]);
    if (stage === "dnd" && !window.confirm(`Never contact ${card.name} again on either channel?`)) return;
    run(() => moveCard(id, stage));
  }

  return (
    <>
      <div className="glass mb-3 flex flex-wrap items-center gap-2 p-3">
        <input className="input !w-64" placeholder="Search name or company" value={query} onChange={(e) => setQuery(e.target.value)} />
        {channel === "email" && (
          <select className="input !w-auto" value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign">
            <option value="">All campaigns</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.code}. {c.name}</option>)}
          </select>
        )}
        <span className="mr-auto text-xs text-muted">Drag cards between columns. Click a card for the full record.</span>
        {pending && <Spinner />}
        {canStart && ready.length > 0 && (
          <button className="btn-gold" disabled={pending} onClick={() => start(selected.length ? selected : ready.map((c) => c.id))}>
            <Play size={14} /> Start automation ({selected.length || ready.length})
          </button>
        )}
      </div>

      <div className="flex gap-3 overflow-x-auto pb-3">
        {stagesFor(channel).map((stage) => {
          const column = shown.filter((c) => c.stage === stage.id);
          return (
            <section
              key={stage.id}
              aria-label={stage.label}
              className={`glass flex max-h-[calc(100vh-15rem)] min-h-72 w-68 shrink-0 flex-col ${over === stage.id ? "!bg-white/90 ring-2 ring-gold-500" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(stage.id); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); drop(stage.id, e.dataTransfer.getData("text/plain")); }}
            >
              <header className="flex items-center gap-2 border-b-2 px-3 py-2.5" style={{ borderColor: stage.color }}>
                <h2 className="flex-1 text-sm font-semibold">{stage.label}</h2>
                <span className="rounded-full bg-white px-2 text-xs font-bold text-muted">{column.length}</span>
              </header>
              <ul className="flex-1 space-y-2 overflow-y-auto p-2">
                {column.map((card) => (
                  <li
                    key={card.id}
                    draggable={card.stage !== "dnd"}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", card.id)}
                    className="group rounded-xl border border-white bg-white/85 p-3 shadow-sm transition hover:shadow-md"
                  >
                    <div className="flex items-start gap-2">
                      {card.stage === "ready" && canStart && (
                        <input type="checkbox" className="mt-0.5" aria-label={`Select ${card.name}`} checked={picked.has(card.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(card.id)) n.add(card.id); return n; })} />
                      )}
                      <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(card.leadId)}>
                        <span className="block truncate text-sm font-semibold text-brand-800">{card.name}</span>
                        <span className="block truncate text-xs text-muted">{card.title}</span>
                        <span className="block truncate text-xs font-medium">{card.company}</span>
                      </button>
                      {card.stage === "ready" && canStart && (
                        <button className="text-muted opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label="Remove from board" onClick={() => run(() => removeFromBoard(card.id))}><X size={13} /></button>
                      )}
                    </div>
                    {card.note && <p className="mt-2 line-clamp-2 rounded-lg bg-brand-50 px-2 py-1 text-xs text-brand-700">{card.note}</p>}
                    {card.error && <p className="mt-1 line-clamp-2 text-xs text-red-600">{card.error}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {card.campaign && <Badge tone="brand">{card.campaign}</Badge>}
                      {card.score != null && <Badge tone={scoreTone(card.score)}>{card.score}</Badge>}
                      {card.hasDraft && <Badge tone="gold">Reply to approve</Badge>}
                      <span className="ml-auto text-[11px] text-muted">{card.last}</span>
                    </div>
                    <select
                      className="mt-2 w-full rounded-lg border border-brand-100 bg-transparent px-1 py-0.5 text-[11px] text-muted lg:sr-only lg:focus:not-sr-only"
                      value={card.stage}
                      aria-label={`Move ${card.name}`}
                      onChange={(e) => drop(e.target.value as Stage, card.id)}
                    >
                      {stagesFor(channel).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </li>
                ))}
                {!column.length && <li className="px-2 py-6 text-center text-xs text-muted">{stage.id === "ready" ? "Send leads here from All leads or Generated leads." : "Empty"}</li>}
              </ul>
            </section>
          );
        })}
      </div>
      {open && <LeadDrawer leadId={open} initialTab={cards.find((c) => c.leadId === open)?.hasDraft ? channel : "details"} onClose={() => setOpen(null)} />}
    </>
  );
}
