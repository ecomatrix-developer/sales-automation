import { LeadCosts } from "@/components/lead-costs";
import { LeadsPage } from "@/components/leads-page";

export const metadata = { title: "Generated leads" };

export default function Page({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  return <LeadsPage path="/generated" title="Generated leads" description="Strong and possible fits from the Lead generator are saved here automatically. Review, research, then send to automation." source="generated" searchParams={searchParams} summary={<LeadCosts />} />;
}
