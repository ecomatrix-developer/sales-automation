import { LeadsPage } from "@/components/leads-page";

export const metadata = { title: "All leads" };

export default function Page({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  return <LeadsPage path="/leads" title="All leads" description="The master list: uploaded, generated, added by hand and inbound. One record per person." searchParams={searchParams} />;
}
