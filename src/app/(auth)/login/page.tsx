import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { signIn } from "@/lib/actions/auth";
import { isDemo } from "@/lib/env";

export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next = "" } = await searchParams;
  return (
    <>
      <h1 className="mb-1 text-center text-xl font-bold">Sign in</h1>
      <p className="mb-5 text-center text-sm text-muted">Use your Ecomatrix work account.</p>
      {error === "access" && !isDemo && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Please sign in. If you already did, your account may be inactive.</p>}
      {isDemo ? (
        <>
          <p className="mb-3 rounded-lg bg-gold-100 p-2.5 text-sm text-gold-700">Demo mode: no password needed.</p>
          <Link href="/dashboard" className="btn-primary w-full !py-2.5">Enter the demo</Link>
        </>
      ) : (
        <>
          <AuthForm action={signIn} submit="Sign in" hidden={{ next }} fields={[
            { name: "email", label: "Work email", type: "email", autoComplete: "email" },
            { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
          ]} />
          <p className="mt-4 text-center text-sm"><Link href="/forgot-password" className="text-brand-600 underline">Forgot your password?</Link></p>
        </>
      )}
    </>
  );
}
