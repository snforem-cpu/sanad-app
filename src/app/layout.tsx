import type { Metadata } from "next";
import "./globals.css";
import SanadFeedbackHost from "@/components/sanad-feedback-host";\nimport PresenceHeartbeat from "@/components/presence-heartbeat";

export const metadata: Metadata = {
  title: "سند | الحياة أسهل",
  description: "شبكة تعاون سودانية ذكية تربط الاحتياجات بالمهارات والفرص.",
  applicationName: "SANAD",
  icons: {
    icon: [{ url: "./icon.svg?v=2", type: "image/svg+xml" }],
    shortcut: [{ url: "./icon.svg?v=2", type: "image/svg+xml" }],
    apple: [{ url: "./sanad-mark.svg?v=2", type: "image/svg+xml" }],
  },
  manifest: "./manifest.webmanifest",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body>{children}<PresenceHeartbeat /><SanadFeedbackHost /></body></html>;
}
