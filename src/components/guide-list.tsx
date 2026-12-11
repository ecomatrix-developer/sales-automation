"use client";

import Link from "next/link";
import { CircleCheck, Play } from "lucide-react";
import { useTour } from "./tour";
import { TRACKS, TRACK_IDS, type GuideStep } from "@/lib/guide";
import type { SetupState } from "@/lib/services/readiness";

export function GuideList({ state }: { state: SetupState }) {
  const start = useTour();
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="glass flex flex-wrap items-center gap-3 p-4 xl:col-span-2">
        <p className="mr-auto text-sm"><b>Hands-on guide, start to finish.</b> You work on the real pages, with test data you can fill in with one press.</p>
        <button className="btn-gold" onClick={() => start(TRACK_IDS[0])}><Play size={14} /> Start from the beginning</button>
      </div>
      {TRACK_IDS.map((id) => {
        const track = TRACKS[id];
        const steps: GuideStep[] = track.steps;
        const checkable = steps.filter((s) => s.done);
        const complete = checkable.filter((s) => state[s.done!]).length;
        const first = Math.max(0, steps.findIndex((s) => s.done && !state[s.done]));
        return (
          <section key={id} className="glass p-4">
            <div className="flex flex-wrap items-start gap-2">
              <div className="mr-auto">
                <h2 className="font-semibold">{track.title}</h2>
                <p className="text-sm text-muted">{track.summary}{checkable.length > 0 && ` ${complete} of ${checkable.length} done.`}</p>
              </div>
              {complete > 0 && complete < checkable.length && <button className="btn-ghost btn-sm" onClick={() => start(id, first)}>Continue where I am</button>}
              <button className="btn-gold btn-sm" onClick={() => start(id)}><Play size={13} /> Start this part</button>
            </div>
            <ol className="mt-3 flex flex-col gap-2">
              {steps.map((s, i) => {
                const done = s.done ? state[s.done] : false;
                return (
                  <li key={s.title} className="flex gap-3 rounded-xl bg-white/60 p-3 text-sm">
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? "bg-emerald-600 text-white" : "bg-brand-100 text-brand-700"}`}>
                      {done ? <CircleCheck size={14} aria-label="Done" /> : i + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-brand-800">{s.title}</p>
                      <p className="mt-0.5 text-muted">{s.body}</p>
                      <p className="mt-1 flex gap-3 text-xs font-semibold">
                        <Link className="text-brand-600 underline" href={s.path.replace("/*", "")}>Open page</Link>
                        <button className="text-brand-600 underline" onClick={() => start(id, i)}>Show me</button>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
