import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { requestReset } from "@/lib/actions/auth";

export const metadata = { title: "Reset password" };

export default function Page() {
  return (
    <>
      <h1 className="mb-1 text-center text-xl font-bold">Reset password</h1>
      <p className="mb-5 text-center text-sm text-muted">We will email you a one-time link.</p>
      <AuthForm action={requestReset} submit="Send link" fields={[{ name: "email", label: "Work email", type: "email", autoComplete: "email" }]} />
      <p className="mt-4 text-center text-sm"><Link href="/login" className="text-brand-600 underline">Back to sign in</Link></p>
    </>
  );
}
