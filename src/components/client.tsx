"use client";

import { createContext, useCallback, useContext, useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, LoaderCircle, X } from "lucide-react";
import type { Result } from "@/lib/actions/result";

type Toast = { id: number; ok: boolean; message: string };
export const ToastContext = createContext<(ok: boolean, message: string) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((ok: boolean, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, ok, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ok ? 5000 : 9000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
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
  return (
    <button type="button" className={className} disabled={pending || disabled} onClick={() => (!confirm || window.confirm(confirm)) && run(action)}>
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
    <div className={`fixed inset-0 z-[65] flex bg-brand-900/35 backdrop-blur-sm ${side ? "justify-end" : "items-center justify-center p-4"}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={`glass-strong flex flex-col overflow-hidden ${side ? "h-full w-full max-w-3xl !rounded-r-none" : `max-h-[92vh] w-full ${wide ? "max-w-3xl" : "max-w-lg"}`}`}>
        <div className="flex items-start justify-between gap-3 border-b border-brand-100 px-5 py-4">
          <div className="min-w-0 font-display text-lg font-semibold text-brand-800">{title}</div>
          <button type="button" className="btn btn-sm text-muted hover:bg-brand-50" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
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
