"use client";

import "react-day-picker/style.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DayPicker } from "react-day-picker";
import { format, parseISO } from "date-fns";
import { CalendarDays, X } from "lucide-react";

interface Props {
  /** yyyy-mm-dd, or empty. */
  value?: string;
  defaultValue?: string;
  /** Sends the choice with a surrounding form. */
  name?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  "aria-label"?: string;
}

const iso = (d: Date) => format(d, "yyyy-MM-dd");

/** A calendar popover. On a phone it opens as a sheet at the bottom of the screen. */
export function DatePicker({ value, defaultValue = "", name, onChange, placeholder = "Pick a date", disabled, clearable = true, className = "input", "aria-label": ariaLabel }: Props) {
  const [own, setOwn] = useState(defaultValue);
  const current = value !== undefined ? value : own;
  const date = current ? parseISO(current) : undefined;
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  const [mobile, setMobile] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const open = place !== null;

  const choose = (v: string) => {
    setOwn(v);
    onChange?.(v);
    setPlace(null);
    button.current?.focus();
  };

  const position = useCallback((): React.CSSProperties => {
    const r = button.current!.getBoundingClientRect();
    const narrow = window.innerWidth < 640;
    setMobile(narrow);
    if (narrow) return { left: 0, right: 0, bottom: 0 };
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 328));
    return window.innerHeight - r.bottom > 360 ? { left, top: r.bottom + 4 } : { left, bottom: window.innerHeight - r.top + 4 };
  }, []);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent | TouchEvent) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setPlace(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setPlace(null);
    const move = (e: Event) => !panel.current?.contains(e.target as Node) && setPlace(position());
    document.addEventListener("mousedown", outside);
    document.addEventListener("touchstart", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("touchstart", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", move);
      window.removeEventListener("scroll", move, true);
    };
  }, [open, position]);

  return (
    <>
      {name && <input type="hidden" name={name} value={current} disabled={disabled} />}
      <button ref={button} type="button" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
        className={`${className} flex cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed`}
        onClick={() => (open ? setPlace(null) : setPlace(position()))}>
        <span className={`truncate ${date ? "" : "text-muted"}`}>{date ? format(date, "d MMM yyyy") : placeholder}</span>
        <span className="flex shrink-0 items-center gap-1">
          {clearable && date && !disabled && (
            <span role="button" tabIndex={0} aria-label="Clear date" className="rounded p-0.5 text-muted hover:text-ink"
              onClick={(e) => { e.stopPropagation(); choose(""); }} onKeyDown={(e) => e.key === "Enter" && (e.stopPropagation(), choose(""))}><X size={13} /></span>
          )}
          <CalendarDays size={15} className="text-muted" />
        </span>
      </button>
      {open && createPortal(
        <>
          {mobile && <div className="fixed inset-0 z-[89] bg-slate-900/40" aria-hidden />}
          <div ref={panel} role="dialog" aria-label="Choose a date" style={place ?? undefined}
            className={`fixed z-[90] border border-brand-200 bg-white text-sm shadow-xl shadow-brand-900/15 ${mobile ? "rounded-t-2xl px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]" : "rounded-xl p-2"}`}>
            <DayPicker mode="single" selected={date} defaultMonth={date} onSelect={(d) => d && choose(iso(d))} weekStartsOn={1} showOutsideDays className="mx-auto w-fit [--rdp-accent-color:#334b7f] [--rdp-accent-background-color:#e6ebf7] [--rdp-day-height:40px] [--rdp-day-width:40px]" />
            <div className="flex justify-between px-1 pt-1">
              <button type="button" className="btn-ghost btn-sm" onClick={() => choose(iso(new Date()))}>Today</button>
              {mobile && <button type="button" className="btn-ghost btn-sm" onClick={() => setPlace(null)}>Close</button>}
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
