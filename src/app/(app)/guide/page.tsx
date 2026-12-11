import { GuideList } from "@/components/guide-list";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { setupState } from "@/lib/services/readiness";

export const metadata = { title: "Guide" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <PageHeader title="Guide" description="Everything from first sign-in to a booked meeting. Steps tick themselves off as you do them." />
      <GuideList state={await setupState()} />
    </>
  );
}
