"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Play, X } from "lucide-react";
import { Modal, Spinner, useAction, useConfirm } from "./client";
import { Select } from "./select";
import { LeadDrawer } from "./lead-drawer";
import { Badge, scoreTone } from "./ui";
import { moveCard, previewStart, removeFromBoard, startCards } from "@/lib/actions/leads";
import { setSending } from "@/lib/actions/workspace";
import type { Outcome } from "@/lib/services/automation";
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
  /** What happens to this person next, in plain words. */
  next: string;
}

/** Where to go to clear a reason a card cannot start. */
function fixFor(reason: string): [string, string] | null {
  if (/LinkedIn messages/.test(reason)) return ["/linkedin-sequence", "Approve them"];
  if (/campaign .* (not approved|paused|not synced)|no campaign/.test(reason)) return ["/campaigns", "Open campaigns"];
  return null;
}

export function Kanban({ cards, channel, campaigns, canStart, noteDefault = false }: { cards: KanbanCard[]; channel: Channel; campaigns: { id: string; code: string; name: string }[]; canStart: boolean; noteDefault?: boolean }) {
  const [withNote, setWithNote] = useState(noteDefault);
  const [campaign, setCampaign] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [starting, setStarting] = useState<{ ids: string[]; check: Outcome | null } | null>(null);
  const { run, pending } = useAction();
  const confirm = useConfirm();

  const shown = cards.filter((c) => (!campaign || c.campaignId === campaign) && (!query || `${c.name} ${c.company}`.toLowerCase().includes(query.toLowerCase())));
  const ready = shown.filter((c) => c.stage === "ready");
  const selected = ready.filter((c) => picked.has(c.id)).map((c) => c.id);
  const ticked = shown.filter((c) => picked.has(c.id)).map((c) => c.id);
  const remove = async (ids: string[]) => {
    if (await confirm(`Remove ${ids.length} card(s) from the board${channel === "email" ? " and from Instantly" : ""}? Nothing more is sent to them. They stay in All leads.`))
      run(() => removeFromBoard(ids), () => setPicked(new Set()));
  };

  const closeStart = useCallback(() => setStarting(null), []);
  /** Opens the check screen: nothing is sent until the person confirms there. */
  const start = (ids: string[]) => {
    setStarting({ ids, check: null });
    run(async () => {
      const r = await previewStart(ids);
      if (r.ok && r.data) setStarting({ ids, check: r.data });
      else setStarting(null);
      return { ...r, message: r.ok ? "Checked. Nothing is sent yet." : r.message };
    });
  };

  async function drop(stage: Stage, id: string) {
    setOver(null);
    const card = cards.find((c) => c.id === id);
    if (!card || card.stage === stage) return;
    if (card.stage === "ready" && stage === "started") return void start([id]);
    if (stage === "dnd" && !(await confirm(`Never contact ${card.name} again on either channel?`))) return;
    run(() => moveCard(id, stage));
  }

  return (
    <>
      <div className="glass mb-3 flex flex-wrap items-center gap-2 p-3">
        <input className="input !w-64" placeholder="Search name or company" value={query} onChange={(e) => setQuery(e.target.value)} />
        {channel === "email" && (
          <Select className="input !w-auto" value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign">
            <option value="">All campaigns</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.code}. {c.name}</option>)}
          </Select>
        )}
        <span className="mr-auto text-xs text-muted">Nothing is contacted until you drag a card to <b>Automation started</b>. Click a card for the full record.</span>
        {pending && <Spinner />}
        {canStart && shown.length > 0 && (
          <button className="btn btn-sm text-brand-600 underline" onClick={() => setPicked(ticked.length === shown.length ? new Set() : new Set(shown.map((c) => c.id)))}>
            {ticked.length === shown.length ? "Clear selection" : `Select all ${shown.length}`}
          </button>
        )}
        {canStart && ticked.length > 0 && (
          <button className="btn-danger" disabled={pending} onClick={() => remove(ticked)}><X size={14} /> Remove ({ticked.length})</button>
        )}
        {canStart && ready.length > 0 && (
          <button data-tour="start-button" className="btn-gold" disabled={pending} onClick={() => start(selected.length ? selected : ready.map((c) => c.id))}>
            <Play size={14} /> Start automation ({selected.length || ready.length})
          </button>
        )}
      </div>

      <div data-tour="board" className="flex gap-3 overflow-x-auto pb-3">
        {stagesFor(channel).map((stage) => {
          const column = shown.filter((c) => c.stage === stage.id);
          return (
            <section
              key={stage.id}
              aria-label={stage.label}
              className={`glass flex max-h-[calc(100dvh-15rem)] min-h-72 w-68 shrink-0 flex-col ${over === stage.id ? "!bg-white/90 ring-2 ring-gold-500" : ""}`}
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
                      {canStart && (
                        <input type="checkbox" className="mt-0.5" aria-label={`Select ${card.name}`} checked={picked.has(card.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(card.id)) n.add(card.id); return n; })} />
                      )}
                      <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(card.leadId)}>
                        <span className="block truncate text-sm font-semibold text-brand-800">{card.name}</span>
                        <span className="block truncate text-xs text-muted">{card.title}</span>
                        <span className="block truncate text-xs font-medium">{card.company}</span>
                      </button>
                      {canStart && (
                        <button className="text-muted hover:text-red-600" aria-label="Remove from board" title="Remove from board" disabled={pending} onClick={() => remove([card.id])}><X size={13} /></button>
                      )}
                    </div>
                    {card.next && <p className="mt-2 text-xs text-muted">{card.next}</p>}
                    {card.note && <p className="mt-2 line-clamp-2 rounded-lg bg-brand-50 px-2 py-1 text-xs text-brand-700">{card.note}</p>}
                    {card.error && <p className="mt-1 line-clamp-2 text-xs text-red-600">{card.error}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {card.campaign && <Badge tone="brand">{card.campaign}</Badge>}
                      {card.score != null && <Badge tone={scoreTone(card.score)}>{card.score}</Badge>}
                      {card.hasDraft && <Badge tone="gold">Reply to approve</Badge>}
                      <span className="ml-auto text-[11px] text-muted">{card.last}</span>
                    </div>
                    <Select
                      className="mt-2 w-full rounded-lg border border-brand-100 bg-transparent px-1 py-0.5 text-[11px] text-muted lg:sr-only lg:focus:not-sr-only"
                      value={card.stage}
                      aria-label={`Move ${card.name}`}
                      onChange={(e) => drop(e.target.value as Stage, card.id)}
                    >
                      {stagesFor(channel).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </Select>
                  </li>
                ))}
                {!column.length && <li className="px-2 py-6 text-center text-xs text-muted">{stage.id === "ready" ? "Send leads here from All leads or Generated leads." : "Empty"}</li>}
              </ul>
            </section>
          );
        })}
      </div>
      {starting && (
        <Modal title={`Start ${channel === "email" ? "email" : "LinkedIn"} outreach`} onClose={closeStart}>
          {!starting.check ? (
            <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> Checking these cards.</p>
          ) : (
            <>
              <p className="text-sm">
                <b>{starting.check.done}</b> of {starting.ids.length} can start.{" "}
                {channel === "email"
                  ? "They are added to the campaign in Instantly, which sends on your schedule."
                  : "A connection request goes first. Messages follow only after the person accepts."}
              </p>
              {starting.check.paused && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-sm text-amber-900">
                  <span className="mr-auto"><b>Sending is switched off.</b> Turn it on to start.</span>
                  <button className="btn-success btn-sm" disabled={pending} onClick={() => run(() => setSending(false), () => start(starting.ids))}><Play size={13} /> Turn sending on</button>
                </div>
              )}
              {starting.check.skipped.length > 0 && (
                <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-sm text-amber-900">
                  {starting.check.skipped.map((x, i) => {
                    const fix = fixFor(x.reason);
                    return <li key={i}><b>{x.name}</b>: {x.reason} {fix && <Link className="font-semibold underline" href={fix[0]}>{fix[1]}</Link>}</li>;
                  })}
                </ul>
              )}
              {channel === "linkedin" && (
                <label className="mt-3 flex items-start gap-2 rounded-xl border border-brand-100 bg-white/70 p-3 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={withNote} onChange={(e) => setWithNote(e.target.checked)} />
                  <span><b>Send the connection note with the invitation</b><span className="block text-xs text-muted">Optional. Unticked, the invitation goes without a note. Free accounts allow only about 5 noted invitations a month, and the note is cut to 300 characters.</span></span>
                </label>
              )}
              <div className="mt-4 flex gap-2">
                <button className="btn-gold" disabled={pending || !starting.check.done || starting.check.paused} onClick={() => run(() => startCards(starting.ids, channel === "linkedin" ? withNote : undefined), () => { setPicked(new Set()); setStarting(null); })}>
                  {pending ? <Spinner /> : <Play size={14} />} Start {starting.check.done} lead(s)
                </button>
                <button className="btn-ghost" onClick={closeStart}>Cancel</button>
              </div>
            </>
          )}
        </Modal>
      )}
      {open && <LeadDrawer leadId={open} initialTab={cards.find((c) => c.leadId === open)?.hasDraft ? channel : "details"} onClose={() => setOpen(null)} />}
    </>
  );
}
