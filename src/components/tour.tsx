"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Compass, Wand2, X } from "lucide-react";
import { TRACKS, TRACK_IDS, type GuideStep, type TrackId } from "@/lib/guide";

interface State {
  track: TrackId;
  index: number;
  /** Hidden so the person can do the step; a small button brings it back. */
  paused: boolean;
}
const KEY = "guide-position";
/** Set once the person has answered the welcome question, so it is not asked again. */
const ASKED = "guide-asked";
const TourContext = createContext<(track: TrackId, index?: number) => void>(() => {});
export const useTour = () => useContext(TourContext);

export function TourProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as State | null;
      if (saved && TRACKS[saved.track]?.steps[saved.index]) setState(saved);
      else if (!localStorage.getItem(ASKED)) setAsking(true);
    } catch {
      /* a broken value just means no tour */
    }
  }, []);

  const save = useCallback((next: State | null) => {
    setState(next);
    // Starting any tour also answers the welcome question.
    setAsking(false);
    localStorage.setItem(ASKED, "yes");
    if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
    else sessionStorage.removeItem(KEY);
  }, []);
  const start = useCallback((track: TrackId, index = 0) => save({ track, index, paused: false }), [save]);

  const steps: GuideStep[] = state ? TRACKS[state.track].steps : [];
  const nextTrack = state ? TRACK_IDS[TRACK_IDS.indexOf(state.track) + 1] : undefined;
  return (
    <TourContext.Provider value={start}>
      {children}
      {asking && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-brand-900/55 p-4">
          <div role="dialog" aria-modal="true" aria-label="Guided tour" className="glass-strong w-full max-w-sm !bg-white p-5 text-center">
            <Compass size={28} className="mx-auto text-gold-700" />
            <h2 className="mt-2 text-lg font-semibold">Would you like a guided tour?</h2>
            <p className="mt-1 text-sm text-muted">You set up the tool yourself as you go, with test data to try on each page. You can open it again any time from Guide.</p>
            <div className="mt-4 flex justify-center gap-2">
              <button className="btn-gold" autoFocus onClick={() => start(TRACK_IDS[0])}>Yes, guide me</button>
              <button className="btn-ghost" onClick={() => save(null)}>No, skip</button>
            </div>
          </div>
        </div>
      )}
      {state && !state.paused && <Spotlight key={`${state.track}-${state.index}`} step={steps[state.index]} index={state.index} total={steps.length} title={TRACKS[state.track].title}
        nextTrack={nextTrack ? TRACKS[nextTrack].title : undefined} onNextTrack={() => nextTrack && start(nextTrack)}
        onMove={(index) => save(index < steps.length ? { ...state, index } : null)} onPause={() => save({ ...state, paused: true })} onEnd={() => save(null)} />}
      {state?.paused && (
        <div className="glass-strong fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-1 p-1.5">
          <button className="btn-primary btn-sm" onClick={() => save({ ...state, paused: false })}><Compass size={13} /> Continue guide ({state.index + 1} of {steps.length})</button>
          <button className="btn btn-sm text-muted" aria-label="End guide" onClick={() => save(null)}><X size={14} /></button>
        </div>
      )}
    </TourContext.Provider>
  );
}

type Box = { top: number; left: number; width: number; height: number };

const text = (el: Element) => (el.textContent ?? "").trim().toLowerCase();

/** Finds what a step points at. An open pop-up is searched before the page behind it. */
function find(target: string): HTMLElement | null {
  const cut = target.indexOf(":");
  const kind = cut < 0 ? "" : target.slice(0, cut);
  const name = target.slice(cut + 1);
  const dialog = document.querySelector<HTMLElement>("[role=dialog][aria-modal=true]");
  if (kind === "css") return dialog?.querySelector<HTMLElement>(name) ?? document.querySelector<HTMLElement>(name);
  if (!kind) return document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
  const wanted = name.toLowerCase();
  const selector = kind === "button" ? "button, a.btn-gold, a.btn-primary" : kind === "field" ? ".label" : "h2";
  for (const root of dialog ? [dialog, document.body] : [document.body]) {
    const all = [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.closest("[data-guide]") && el.offsetParent !== null);
    const hit = all.find((el) => text(el) === wanted) ?? all.find((el) => text(el).startsWith(wanted));
    if (!hit) continue;
    if (kind === "field") return hit.parentElement;
    if (kind === "section") return hit.closest<HTMLElement>("section, .glass") ?? hit;
    return hit;
  }
  return null;
}

type Input = HTMLInputElement | HTMLTextAreaElement;

/** Types a value the way a person would, so the form on screen notices it. */
function type(target: string, value: string) {
  const el = find(target);
  const input = el?.matches("input, textarea") ? (el as Input) : el?.querySelector<Input>("input, textarea");
  if (!input || input.disabled) return false;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

const onPage = (path: string) => {
  const want = path.split("?")[0];
  return want.endsWith("/*") ? window.location.pathname.startsWith(want.slice(0, -1)) : window.location.pathname === want;
};

function Spotlight({ step, index, total, title, nextTrack, onNextTrack, onMove, onPause, onEnd }: {
  step: GuideStep; index: number; total: number; title: string; nextTrack?: string; onNextTrack: () => void;
  onMove: (i: number) => void; onPause: () => void; onEnd: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [box, setBox] = useState<Box | null>(null);
  const [here, setHere] = useState(true);
  const [filled, setFilled] = useState<"" | "yes" | "no">("");
  const anyCampaign = step.path.endsWith("/*");
  const home = anyCampaign ? step.path.slice(0, -2) : step.path;

  // Once per step: go to its page. A campaign step stays wherever the person's campaign opens.
  useEffect(() => {
    if (anyCampaign) return;
    const query = step.path.split("?")[1];
    if (!onPage(step.path) || (query && !window.location.search.includes(query))) router.push(step.path);
  }, [step, anyCampaign, router]);

  // The page may still be loading, so keep looking for the target and follow it as it moves.
  useEffect(() => {
    let scrolled = false;
    const measure = () => {
      setHere(onPage(step.path));
      const el = onPage(step.path) && step.target ? find(step.target) : null;
      if (!el) return setBox(null);
      if (!scrolled) {
        el.scrollIntoView({ block: el.getBoundingClientRect().height > window.innerHeight * 0.6 ? "start" : "center" });
        scrolled = true;
      }
      const r = el.getBoundingClientRect();
      const top = Math.max(8, r.top - 6);
      const next = { top, left: Math.max(8, r.left - 6), width: Math.min(r.width + 12, window.innerWidth - 16), height: Math.max(32, Math.min(r.bottom + 6, window.innerHeight - 8) - top) };
      setBox((old) => (old && old.top === next.top && old.left === next.left && old.width === next.width && old.height === next.height ? old : next));
    };
    measure();
    const timer = setInterval(measure, 250);
    return () => clearInterval(timer);
  }, [step, pathname]);

  // "Press this button" steps move on once it has been pressed. Saving refreshes the page,
  // so the timer must outlive re-renders and is cancelled only when the step is left.
  const advance = useRef(() => {});
  advance.current = () => index + 1 < total && onMove(index + 1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!step.click || !step.target) return;
    const onClick = (e: MouseEvent) => {
      if (!find(step.target!)?.contains(e.target as Node)) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => advance.current(), 500);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [step]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The card goes wherever it does not cover the lit-up part.
  const W = 380;
  const H = step.fill || step.example ? 380 : 260;
  let style: React.CSSProperties = { bottom: 12, right: 12 };
  if (box && window.innerWidth >= 640) {
    const left = Math.min(box.left, window.innerWidth - W - 12);
    if (window.innerHeight - box.top - box.height > H) style = { top: box.top + box.height + 12, left };
    else if (box.top > H) style = { bottom: window.innerHeight - box.top + 12, left };
    else if (window.innerWidth - box.left - box.width > W + 24) style = { bottom: 12, left: box.left + box.width + 12 };
    else if (box.left > W + 24) style = { bottom: 12, left: box.left - W - 12 };
  } else if (box && box.top + box.height / 2 > window.innerHeight / 2) {
    style = { top: 12, right: 12 };
  }
  const last = index + 1 === total;

  return (
    <div data-guide>
      {/* Only dims: clicks pass straight through, so the person can work on the page. */}
      {box && <div className="pointer-events-none fixed z-[70] rounded-2xl ring-2 ring-gold-500 transition-all duration-200" style={{ ...box, boxShadow: "0 0 0 200vmax rgb(15 23 45 / 0.45)" }} />}
      <div role="dialog" aria-label={step.title} className="glass-strong fixed z-[75] max-h-[60dvh] w-[min(380px,calc(100vw-1.5rem))] overflow-y-auto !bg-white p-4 shadow-2xl" style={style}>
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-gold-700">{title} · step {index + 1} of {total}</p>
          <button className="btn btn-sm -mt-1 -mr-1 text-muted" aria-label="End guide" onClick={onEnd}><X size={14} /></button>
        </div>
        <h2 className="mt-1 text-base font-semibold">{step.title}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-ink">{step.body}</p>
        {step.fill && (
          <div className="mt-2 rounded-xl border border-brand-200 bg-brand-50 p-2.5 text-xs">
            <p className="font-semibold text-brand-800">Test data</p>
            <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-muted">{step.fill.map(([, v]) => v).join("\n")}</p>
            <button className="btn-gold btn-sm mt-2" onClick={() => setFilled(step.fill!.map(([t, v]) => type(t, v)).some(Boolean) ? "yes" : "no")}><Wand2 size={13} /> Fill it in for me</button>
            {filled && <span className="ml-2 font-semibold text-brand-700" role="status">{filled === "yes" ? "Filled in." : "Open the form first."}</span>}
          </div>
        )}
        {step.example && (
          <p className="mt-2 rounded-xl border border-dashed border-brand-300 p-2.5 text-xs whitespace-pre-wrap text-muted"><b className="text-brand-800">Example (type your own)</b>{"\n"}{step.example}</p>
        )}
        {!box && step.target && (
          <p className="mt-2 text-xs font-semibold text-amber-700">
            {!here && anyCampaign ? <>Open your campaign to continue. <Link className="underline" href={home}>Go to campaigns</Link></> : !here ? <Link className="underline" href={home}>Go back to this step&apos;s page</Link> : "This is not on screen yet. Finish the step before, or press Next to skip."}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn-ghost btn-sm" disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowLeft size={13} /> Back</button>
          {last && nextTrack
            ? <button className="btn-primary btn-sm" onClick={onNextTrack}>Next part <ArrowRight size={13} /></button>
            : <button className="btn-primary btn-sm" onClick={() => onMove(index + 1)}>{last ? "Finish" : <>Next <ArrowRight size={13} /></>}</button>}
          {last && nextTrack && <button className="btn-ghost btn-sm" onClick={onEnd}>Finish</button>}
          <button className="btn btn-sm ml-auto text-brand-700 underline" onClick={onPause}>Hide</button>
        </div>
      </div>
    </div>
  );
}
