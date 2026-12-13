import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Bot, KanbanSquare, MailCheck, Radar, ShieldCheck, UserCheck } from "lucide-react";
import { Linkedin, Mail } from "@/components/icons";
import { CAMPAIGN_SEEDS } from "@/lib/seed-data";

const FEATURES = [
  [Radar, "Find the right people", "Search by title, region and industry through Instantly SuperSearch or LinkedIn, then review, export or save."],
  [Mail, "Email sequences", "Six service campaigns with their own templates and timing, sent from your mailboxes through Instantly."],
  [Linkedin, "LinkedIn outreach", "Invitations and follow-ups through Unipile, paced within daily limits, or run as a manual task list."],
  [KanbanSquare, "One pipeline", "Every lead on a board from ready to meeting booked, with both conversations on the same record."],
  [Bot, "Master reply agent", "One prompt and one set of documents behind every drafted reply, tested before it goes live."],
  [ShieldCheck, "Guardrails built in", "Opt-outs respected, bounce auto-pause, sending window and a single switch that stops everything."],
] as const;

const FLOW = [
  [Radar, "Research", "Generate or upload leads and score their fit."],
  [MailCheck, "Sequence", "Send them to a campaign and start outreach."],
  [Bot, "Draft", "A reply arrives and the AI writes an answer."],
  [UserCheck, "Approve", "You edit, rewrite or send. Nothing goes alone."],
] as const;

export default function Landing() {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <header className="glass sticky top-3 z-20 mt-3 flex items-center justify-between gap-3 px-4 py-3">
        <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={182} height={34} priority />
        <nav className="flex items-center gap-1 sm:gap-4">
          <a href="#platform" className="hidden text-sm font-semibold text-brand-700 sm:block">Platform</a>
          <a href="#services" className="hidden text-sm font-semibold text-brand-700 sm:block">Services</a>
          <a href="#approval" className="hidden text-sm font-semibold text-brand-700 sm:block">Approval</a>
          <Link href="/login" className="btn-primary">Sign in</Link>
        </nav>
      </header>

      <main>
      <section className="grid items-center gap-10 py-16 lg:grid-cols-[1.1fr_1fr] lg:py-24">
        <div>
          <p className="text-xs font-bold tracking-[0.2em] text-gold-700">DIGITAL ENGINEERING. MEASURABLE IMPACT.</p>
          <h1 className="mt-4 text-4xl leading-[1.12] font-bold sm:text-5xl">
            Start the right engineering conversations, <span className="text-gold-500">and approve every reply.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted">
            The Ecomatrix outreach console brings lead research, email and LinkedIn into one place, with an assistant that drafts and a person who decides.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/login" className="btn-gold !px-5 !py-3">Open the console <ArrowRight size={16} /></Link>
            <a href="#platform" className="btn-ghost !px-5 !py-3">See what it does</a>
          </div>
          <p className="mt-4 text-xs text-muted">For the Ecomatrix team. Accounts are created by invitation.</p>
        </div>

        <div className="glass p-4" aria-label="Illustration of the approval screen">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-bold text-muted">Example approval</span>
            <span className="badge border-gold-400/70 bg-gold-100 text-gold-700">Interested</span>
          </div>
          <p className="max-w-[85%] rounded-2xl border border-slate-200 bg-white p-3 text-sm">We are reviewing energy modelling support for a mid-rise project. How would a first piece of work look?</p>
          <div className="mt-3 ml-auto max-w-[90%] rounded-2xl border border-gold-400/70 bg-gold-100/60 p-3 text-sm">
            <p>Happy to explain. We usually start with a paid pilot at a reduced rate on one live model, so your team can judge the output. Would a 20-minute call this week help?</p>
            <p className="mt-2 text-[11px] font-semibold text-gold-700">Drafted by AI · waiting for approval</p>
          </div>
          <div className="mt-4 flex gap-2">
            <span className="btn-success btn-sm">Send reply</span>
            <span className="btn-ghost btn-sm">Update with AI</span>
            <span className="btn-danger btn-sm">Reject</span>
          </div>
        </div>
      </section>

      <section id="platform" className="scroll-mt-24 py-10">
        <h2 className="text-2xl font-bold">One console for the whole outreach cycle</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([Icon, title, text]) => (
            <article key={title} className="glass p-5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-gold-400"><Icon size={19} /></span>
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-1.5 text-sm text-muted">{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="services" className="scroll-mt-24 py-10">
        <h2 className="text-2xl font-bold">A campaign for each service</h2>
        <p className="mt-1 text-muted">Energy modelling, BIM and digital engineering for smarter design decisions.</p>
        <ul className="mt-6 grid gap-3 md:grid-cols-2">
          {CAMPAIGN_SEEDS.map((c) => (
            <li key={c.code} className="glass flex gap-4 p-4">
              <span className="font-display grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold-500 font-bold text-brand-900">{c.code}</span>
              <div>
                <h3 className="font-semibold">{c.name}</h3>
                <p className="text-sm text-muted">{c.audience}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section id="approval" className="scroll-mt-24 py-10">
        <div className="rounded-3xl bg-brand-800 p-6 text-white sm:p-10">
          <h2 className="!text-white text-2xl font-bold">The assistant drafts. A person sends.</h2>
          <p className="mt-2 max-w-2xl text-brand-100">Replies on email and LinkedIn, including messages nobody asked for, wait for a click. Hot leads reach the owner by email with the draft attached.</p>
          <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FLOW.map(([Icon, title, text], i) => (
              <li key={title} className="glass-dark p-4">
                <div className="flex items-center justify-between"><Icon size={20} className="text-gold-400" /><span className="font-display text-2xl font-bold text-white/25">{i + 1}</span></div>
                <p className="mt-3 font-semibold">{title}</p>
                <p className="mt-1 text-sm text-brand-100">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      </main>

      <footer className="flex flex-wrap items-start justify-between gap-6 border-t border-brand-200/70 py-10 text-sm text-muted">
        <div>
          <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={160} height={30} />
          <p className="mt-2">Engineering High Performance Buildings</p>
        </div>
        <div>
          <p className="font-semibold text-ink">Offices</p>
          <p>Vancouver · (+1) 204 894 0387</p>
          <p>Nagpur · (+91) 932 273 7166</p>
        </div>
        <div>
          <p className="font-semibold text-ink">Contact</p>
          <p><a href="mailto:anup@ecomatrix.io" className="inline-block py-1 underline">anup@ecomatrix.io</a></p>
          <p><a href="https://ecomatrix.io/" className="inline-block py-1 underline">ecomatrix.io</a></p>
          <p><a href="https://www.linkedin.com/company/ecomatrix-engineering-pvt-ltd/" className="inline-block py-1 underline" target="_blank" rel="noreferrer">LinkedIn</a></p>
        </div>
        <p className="w-full text-xs">© 2026 Ecomatrix Engineering Pvt. Ltd.</p>
      </footer>
    </div>
  );
}
