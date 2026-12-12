import { ErrorScreen } from "@/components/error-screen";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return <ErrorScreen code="404" title="Page not found" message="This page does not exist or has moved. Check the address, or go back to the dashboard." />;
}
