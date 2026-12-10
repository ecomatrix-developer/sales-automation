import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { Result } from "./result";

export async function run<T = undefined>(fn: () => Promise<{ message: string; data?: T } | string>): Promise<Result<T>> {
  try {
    const out = await fn();
    revalidatePath("/", "layout");
    return typeof out === "string" ? { ok: true, message: out } : { ok: true, ...out };
  } catch (e) {
    unstable_rethrow(e);
    revalidatePath("/", "layout");
    return { ok: false, message: (e as Error).message };
  }
}
