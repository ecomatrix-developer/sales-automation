import Image from "next/image";
import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm">
        <div className="glass-strong p-7">
          <Link href="/" className="mb-6 block"><Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={214} height={40} className="mx-auto" priority /></Link>
          {children}
        </div>
        <Link href="/" className="btn-ghost mt-4 flex w-full justify-center">← Back to home</Link>
        <p className="mt-3 text-center text-xs text-muted">Ecomatrix Outreach · internal tool</p>
      </div>
    </main>
  );
}
