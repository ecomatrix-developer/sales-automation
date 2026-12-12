"use client";
import Image from "next/image";
import Link from "next/link";

/** One look for every error page: the code, what it means, and a way out. */
export function ErrorScreen({ code, title, message, digest, onRetry, bare = false }: { code: string; title: string; message: string; digest?: string; onRetry?: () => void; bare?: boolean }) {
  return (
    <main className={`grid place-items-center p-4 ${bare ? "min-h-[60dvh]" : "min-h-dvh"}`}>
      <div className="glass-strong w-full max-w-md p-8 text-center">
        <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={182} height={34} className="mx-auto" />
        <p className="mt-6 text-6xl font-extrabold tracking-tight text-brand-600">{code}</p>
        <h1 className="mt-2 text-xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted">{message}</p>
        {digest && <p className="mt-3 text-[11px] text-muted">Error reference: <span className="font-mono">{digest}</span>. It has been emailed to the team.</p>}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          {onRetry && <button className="btn-primary" onClick={onRetry}>Try again</button>}
          <Link href="/dashboard" className={onRetry ? "btn-ghost" : "btn-primary"}>Go to the dashboard</Link>
          <Link href="/" className="btn-ghost">Back to home</Link>
        </div>
      </div>
    </main>
  );
}
