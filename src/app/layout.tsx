import type { Metadata, Viewport } from "next";
import { Inter, Montserrat } from "next/font/google";
import { ToastProvider } from "@/components/client";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "Ecomatrix Outreach", template: "%s · Ecomatrix Outreach" },
  description: "Lead research, email and LinkedIn outreach, and approved-by-you replies for Ecomatrix Engineering.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#334b7f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${montserrat.variable}`}>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
