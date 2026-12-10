import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="glass-strong max-w-sm p-8 text-center">
        <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={182} height={34} className="mx-auto" />
        <h1 className="mt-6 text-xl font-bold">Page not found</h1>
        <Link href="/dashboard" className="btn-primary mt-4">Go to the dashboard</Link>
      </div>
    </main>
  );
}
