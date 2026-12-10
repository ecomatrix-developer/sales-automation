import { AuthForm } from "@/components/auth-form";
import { setPassword } from "@/lib/actions/auth";

export const metadata = { title: "Choose a password" };

export default function Page() {
  return (
    <>
      <h1 className="mb-1 text-center text-xl font-bold">Choose a password</h1>
      <p className="mb-5 text-center text-sm text-muted">At least 10 characters.</p>
      <AuthForm action={setPassword} submit="Save password" fields={[
        { name: "password", label: "New password", type: "password", autoComplete: "new-password" },
        { name: "confirm", label: "Repeat it", type: "password", autoComplete: "new-password" },
      ]} />
    </>
  );
}
