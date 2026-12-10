import Link from "next/link";
import { Linkedin, Mail } from "./icons";
import { STAGES, type Channel, type Stage } from "@/lib/types";

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export const Card = ({ className = "", children }: { className?: string; children: React.ReactNode }) => (
  <section className={`glass p-4 sm:p-5 ${className}`}>{children}</section>
);

/** The Email / LinkedIn switch that appears on every channel page. */
export function ChannelSwitch({ channel, path, extra = {}, counts }: { channel: Channel; path: string; extra?: Record<string, string>; counts?: Record<Channel, number> }) {
  return (
    <nav aria-label="Channel" className="glass inline-flex gap-1 !rounded-xl p-1">
      {(["email", "linkedin"] as Channel[]).map((c) => {
        const Icon = c === "email" ? Mail : Linkedin;
        return (
          <Link
            key={c}
            href={`${path}?${new URLSearchParams({ ...extra, channel: c })}`}
            aria-current={c === channel ? "page" : undefined}
            className={`btn btn-sm ${c === channel ? "bg-brand-600 text-white" : "text-brand-700 hover:bg-white/80"}`}
          >
            <Icon size={14} />
            {c === "email" ? "Email" : "LinkedIn"}
            {counts && <span className="opacity-70">{counts[c]}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export const parseChannel = (v: string | string[] | undefined): Channel => (v === "linkedin" ? "linkedin" : "email");

export function StageBadge({ stage }: { stage: Stage }) {
  const s = STAGES.find((x) => x.id === stage)!;
  return (
    <span className="badge bg-white/70" style={{ color: s.color, borderColor: `${s.color}55` }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

const TONES = {
  good: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
  bad: "border-red-200 bg-red-50 text-red-700",
  brand: "border-brand-200 bg-brand-50 text-brand-700",
  gold: "border-gold-400/60 bg-gold-100 text-gold-700",
  plain: "border-slate-200 bg-white/70 text-slate-600",
};
export type Tone = keyof typeof TONES;
export const Badge = ({ tone = "plain", children }: { tone?: Tone; children: React.ReactNode }) => <span className={`badge ${TONES[tone]}`}>{children}</span>;

export const Empty = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="px-6 py-12 text-center">
    <p className="font-display font-semibold text-brand-700">{title}</p>
    {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>}
  </div>
);

export const scoreTone = (n: number | null): Tone => (n == null ? "plain" : n >= 70 ? "good" : n >= 50 ? "warn" : "plain");

export const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "";
