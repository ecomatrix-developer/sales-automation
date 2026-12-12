"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, CircleHelp, LoaderCircle, X } from "lucide-react";
import type { Result } from "@/lib/actions/result";

type Toast = { id: number; ok: boolean; message: string };
export const ToastContext = createContext<(ok: boolean, message: string) => void>(() => {});

const ConfirmContext = createContext<(message: string) => Promise<boolean>>(async () => false);
/** Asks "are you sure?" inside the app and resolves to the answer. */
export const useConfirm = () => useContext(ConfirmContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [question, setQuestion] = useState<{ message: string; answer: (yes: boolean) => void } | null>(null);
  const waiting = useRef<((yes: boolean) => void) | null>(null);
  const ask = useCallback(
    (message: string) =>
      new Promise<boolean>((resolve) => {
        waiting.current?.(false);
        const answer = (yes: boolean) => {
          waiting.current = null;
          setQuestion(null);
          resolve(yes);
        };
        waiting.current = answer;
        setQuestion({ message, answer });
      }),
    [],
  );
  // Escape answers "no", and is caught first so a pop-up underneath stays open.
  useEffect(() => {
    if (!question) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      question.answer(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [question]);
  const push = useCallback((ok: boolean, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, ok, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ok ? 5000 : 9000);
  }, []);
  // Form errors ("fill in this field") show as a toast instead of the browser's bubble.
  useEffect(() => {
    let reported = false;
    const onInvalid = (e: Event) => {
      e.preventDefault();
      if (reported) return;
      reported = true;
      setTimeout(() => (reported = false), 0);
      const field = e.target as HTMLInputElement;
      const name = field.closest("label")?.querySelector(".label")?.textContent || field.getAttribute("aria-label") || field.placeholder || "This field";
      push(false, `${name}: ${field.validity.patternMismatch && field.title ? field.title : field.validationMessage}`);
      field.focus();
    };
    document.addEventListener("invalid", onInvalid, true);
    return () => document.removeEventListener("invalid", onInvalid, true);
  }, [push]);
  return (
    <ToastContext.Provider value={push}>
      <ConfirmContext.Provider value={ask}>{children}</ConfirmContext.Provider>
      {question && (
        <div className="fixed inset-0 z-[95] flex items-start justify-center bg-brand-900/30 px-4 pt-20" onMouseDown={(e) => e.target === e.currentTarget && question.answer(false)}>
          <div role="alertdialog" aria-label="Please confirm" className="glass-strong w-full max-w-md !bg-white p-4 shadow-2xl">
            <p className="flex gap-3 text-sm leading-relaxed"><CircleHelp size={20} className="mt-0.5 shrink-0 text-gold-700" /> {question.message}</p>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={() => question.answer(false)}>Cancel</button>
              <button type="button" className="btn-primary btn-sm" autoFocus onClick={() => question.answer(true)}>Yes, continue</button>
            </div>
          </div>
        </div>
      )}
      <div className="pointer-events-none fixed right-4 bottom-20 z-[80] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="glass-strong flex items-start gap-2.5 p-3 text-sm">
            {t.ok ? <CircleCheck size={18} className="shrink-0 text-emerald-600" /> : <CircleAlert size={18} className="shrink-0 text-red-600" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Runs a server action, shows its message and tracks the pending state. */
export function useAction() {
  const toast = useContext(ToastContext);
  const [pending, start] = useTransition();
  const run = useCallback(
    <T,>(action: () => Promise<Result<T>>, after?: (r: Result<T>) => void) => {
      start(async () => {
        try {
          const result = await action();
          toast(result.ok, result.message);
          if (result.ok) after?.(result);
        } catch {
          toast(false, "Something went wrong. Please try again.");
        }
      });
    },
    [toast],
  );
  return { run, pending };
}

export function ActionButton({ action, children, className = "btn-ghost", confirm, disabled }: {
  action: () => Promise<Result<unknown>>;
  children: React.ReactNode;
  className?: string;
  confirm?: string;
  disabled?: boolean;
}) {
  const { run, pending } = useAction();
  const ask = useConfirm();
  return (
    <button type="button" className={className} disabled={pending || disabled} onClick={async () => (!confirm || (await ask(confirm))) && run(action)}>
      {pending && <LoaderCircle size={14} className="animate-spin" />}
      {children}
    </button>
  );
}

export const Spinner = () => <LoaderCircle size={14} className="animate-spin" />;

export function Modal({ title, onClose, children, wide, side }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean; side?: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);
  if (!mounted) return null;
  // Drawn on the page body: inside a frosted panel, "fixed" would be trapped in that panel.
  return createPortal(
    <div className={`fixed inset-0 z-[65] flex bg-brand-900/35 backdrop-blur-sm ${side ? "justify-end" : "items-end justify-center sm:items-center sm:p-4"}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={`glass-strong flex flex-col overflow-hidden ${side ? "h-full w-full max-w-3xl !rounded-r-none" : `max-h-[92dvh] w-full !rounded-b-none sm:!rounded-2xl ${wide ? "max-w-3xl" : "max-w-lg"}`}`}>
        <div className="flex items-start justify-between gap-3 border-b border-brand-100 px-5 py-4">
          <div className="min-w-0 font-display text-lg font-semibold text-brand-800">{title}</div>
          <button type="button" className="btn btn-sm text-muted hover:bg-brand-50" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="label">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
  </label>
);
