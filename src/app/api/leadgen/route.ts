import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { can, currentUser } from "@/lib/auth";
import { stepRun } from "@/lib/leadgen/engine";

export const maxDuration = 60;

/** The open results page calls this to move a search forward. A route, so it never blocks button clicks. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user || !can(user.role, "leads.bulk")) return new NextResponse("Forbidden", { status: 403 });
  const id = new URL(request.url).searchParams.get("run");
  if (!id) return new NextResponse("Missing run", { status: 400 });
  try {
    const run = await stepRun(id);
    revalidatePath("/lead-generator");
    return NextResponse.json({ status: run?.status ?? "cancelled" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
