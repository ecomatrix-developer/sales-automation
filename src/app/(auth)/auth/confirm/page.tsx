import { AuthForm } from "@/components/auth-form";
import { confirmToken } from "@/lib/actions/auth";

export const metadata = { title: "Confirm", referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash = "", type = "recovery" } = await searchParams;
  return (
    <>
      <h1 className="mb-1 text-center text-xl font-bold">{type === "invite" ? "Welcome to the team" : "Reset your password"}</h1>
      <p className="mb-5 text-center text-sm text-muted">Continue to choose your password.</p>
      <AuthForm action={confirmToken} submit="Continue" hidden={{ token_hash, type }} />
    </>
  );
}
