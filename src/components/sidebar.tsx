"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Bot, ChartLine, Compass, Contact, Inbox, KanbanSquare, BarChart3, CalendarCheck, LayoutDashboard, LogOut, ShieldCheck, Megaphone, Menu, MessageSquare, PlugZap, Radar, Settings, Sparkles, Target, Users, X } from "lucide-react";
import { signOut } from "@/lib/actions/auth";

/** Third item: the permission needed to see the link. */
const GROUPS = [
  { title: "Overview", items: [["/guide", "Guide", Compass], ["/dashboard", "Dashboard", LayoutDashboard], ["/reports", "Reports", BarChart3, "reports.view"], ["/tasks", "My day", CalendarCheck, "leads.edit"]] },
  { title: "Leads", items: [["/lead-generator", "Lead generator", Radar, "leads.bulk"], ["/icp", "Ideal customer", Target, "settings.manage"], ["/generated", "Generated leads", Sparkles, "leads.bulk"], ["/leads", "All leads", Users]] },
  { title: "Outreach", items: [["/automation", "Automation", KanbanSquare], ["/inbox", "Approvals", Inbox, "replies.draft"], ["/campaigns", "Email campaigns", Megaphone], ["/email-analytics", "Email analytics", ChartLine, "reports.view"], ["/instantly-contacts", "Instantly contacts", Contact, "reports.view"], ["/linkedin-sequence", "LinkedIn messages", MessageSquare], ["/reply-agent", "Master reply agent", Bot, "agent.manage"]] },
  { title: "Workspace", items: [["/accounts", "Accounts", PlugZap, "integrations.manage"], ["/team", "Team and roles", ShieldCheck, "team.manage"], ["/settings", "Settings", Settings, "settings.manage"]] },
] as const;

export function Sidebar({ user, pending, paused }: { user: { name: string; roleName: string; permissions: readonly string[] }; pending: number; paused: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="glass sticky top-0 z-30 flex items-center justify-between !rounded-none px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 lg:hidden">
        <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={150} height={28} priority />
        <button className="btn-ghost btn-sm" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Menu">{open ? <X size={18} /> : <Menu size={18} />}</button>
      </div>
      {open && <div className="fixed inset-0 z-30 bg-brand-900/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <aside className={`${open ? "flex" : "hidden"} glass fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] lg:w-64 flex-col !rounded-none lg:sticky lg:top-0 lg:flex lg:h-dvh lg:shrink-0`}>
        <Link href="/dashboard" className="block border-b border-white/70 px-5 py-5">
          <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={196} height={36} priority />
          <span className="mt-1.5 block text-[11px] font-semibold tracking-[0.18em] text-muted">OUTREACH CONSOLE</span>
        </Link>
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {GROUPS.map((g) => ({ ...g, items: g.items.filter((it) => !it[3] || user.permissions.includes(it[3])) })).filter((g) => g.items.length).map((g) => (
            <div key={g.title}>
              <p className="mb-1 px-3 text-[11px] font-semibold text-muted/80">{g.title}</p>
              {g.items.map(([href, label, Icon]) => {
                const active = path === href || path.startsWith(`${href}/`);
                return (
                  <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${active ? "bg-brand-600 text-white shadow-md shadow-brand-600/25" : "text-brand-800 hover:bg-white/70"}`}>
                    <Icon size={17} className={active ? "text-gold-400" : "text-brand-500"} />
                    <span className="flex-1">{label}</span>
                    {href === "/inbox" && pending > 0 && <span className="rounded-full bg-gold-500 px-1.5 text-[11px] font-bold text-brand-900">{pending}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-white/70 p-3">
          <Link href="/settings" className={`mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold ${paused ? "bg-amber-100/80 text-amber-900" : "bg-emerald-100/70 text-emerald-900"}`}>
            <span className={`h-2 w-2 rounded-full ${paused ? "bg-amber-500" : "bg-emerald-500"}`} />
            {paused ? "Sending paused" : "Sending is on"}
          </Link>
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p className="text-xs text-muted">{user.roleName}</p>
            </div>
            <form action={signOut}><button className="btn-ghost btn-sm" aria-label="Sign out"><LogOut size={14} /></button></form>
          </div>
        </div>
      </aside>
    </>
  );
}
