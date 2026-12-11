"use client";

import { Children, isValidElement, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Clock, Search } from "lucide-react";

interface Props {
  /** Plain <option> elements, as for a normal select. */
  children: React.ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  /** Set it to send the choice with a surrounding form. */
  name?: string;
  disabled?: boolean;
  className?: string;
  onChange?: (e: { target: { value: string } }) => void;
  "aria-label"?: string;
  icon?: React.ReactNode;
}

export function Select({ children, value, defaultValue, name, disabled, className = "input", onChange, icon, "aria-label": ariaLabel }: Props) {
  const options = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string | number; children?: React.ReactNode }>(child)) return [];
    const text = Children.toArray(child.props.children).join("");
    return [{ value: String(child.props.value ?? text), text }];
  });
  const [own, setOwn] = useState(String(defaultValue ?? options[0]?.value ?? ""));
  const current = value !== undefined ? String(value) : own;
  const selected = options.find((o) => o.value === current) ?? options[0];

  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const open = place !== null;
  const searchable = options.length > 10;
  const shown = query ? options.filter((o) => o.text.toLowerCase().includes(query.toLowerCase())) : options;

  /** Under the button, or above it when there is more room there. Never off screen. */
  const position = useCallback((): React.CSSProperties => {
    const r = button.current!.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 220), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    return below >= 240 || below >= r.top
      ? { left, width, top: r.bottom + 4, maxHeight: Math.min(300, below) }
      : { left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(300, r.top - 12) };
  }, []);

  const show = () => {
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === selected?.value)));
    setPlace(position());
  };
  const close = () => {
    setPlace(null);
    button.current?.focus();
  };
  const pick = (v: string) => {
    setOwn(v);
    onChange?.({ target: { value: v } });
    close();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setPlace(null);
    };
    const follow = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) setPlace(position());
    };
    document.addEventListener("mousedown", outside);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [open, position]);

  // Keys are caught first, so Escape closes the list and not the pop-up behind it.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.key === "Tab") return setPlace(null);
    if (!["Escape", "ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") close();
    else if (e.key === "Enter") shown[active] && pick(shown[active].value);
    else setActive((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
  };
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open]);

  useEffect(() => {
    if (open) panel.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  return (
    <>
      {name && <input type="hidden" name={name} value={selected?.value ?? ""} disabled={disabled} />}
      <button
        ref={button} type="button" role="combobox" aria-expanded={open} aria-controls={listId} aria-haspopup="listbox" aria-label={ariaLabel} disabled={disabled}
        className={`${className} flex cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed`}
        onClick={() => (open ? setPlace(null) : show())}
        onKeyDown={(e) => !open && (e.key === "ArrowDown" || e.key === "ArrowUp") && (e.preventDefault(), show())}
      >
        <span className="flex min-w-0 items-center gap-2">{icon}<span className="truncate">{selected?.text}</span></span>
        <ChevronDown size={15} className={`shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && createPortal(
        <div ref={panel} className="fixed z-[90] flex flex-col overflow-hidden rounded-xl border border-brand-200 bg-white text-sm shadow-xl shadow-brand-900/15" style={place}>
          {searchable && (
            <label className="flex items-center gap-2 border-b border-brand-100 px-3 py-2">
              <Search size={14} className="text-muted" />
              <input className="w-full bg-transparent outline-none" autoFocus placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
            </label>
          )}
          <ul id={listId} role="listbox" className="overflow-y-auto p-1">
            {shown.map((o, i) => (
              <li key={o.value} data-index={i} role="option" aria-selected={o.value === selected?.value}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${i === active ? "bg-brand-50" : ""} ${o.value === selected?.value ? "font-semibold text-brand-700" : "text-ink"}`}
                onMouseEnter={() => setActive(i)} onClick={() => pick(o.value)}>
                <span>{o.text}</span>
                {o.value === selected?.value && <Check size={14} className="shrink-0" />}
              </li>
            ))}
            {!shown.length && <li className="px-2.5 py-2 text-muted">Nothing found</li>}
          </ul>
        </div>,
        document.body,
      )}
    </>
  );
}

const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`).concat("23:59");

/** A time of day, kept as "HH:MM". */
export function TimeSelect({ value, onChange, disabled, "aria-label": ariaLabel }: { value: string; onChange: (value: string) => void; disabled?: boolean; "aria-label"?: string }) {
  const times = QUARTERS.includes(value) ? QUARTERS : [...QUARTERS, value].sort();
  return (
    <Select value={value} disabled={disabled} aria-label={ariaLabel} icon={<Clock size={14} className="shrink-0 text-muted" />} onChange={(e) => onChange(e.target.value)}>
      {times.map((t) => <option key={t} value={t}>{clock(t)}</option>)}
    </Select>
  );
}
