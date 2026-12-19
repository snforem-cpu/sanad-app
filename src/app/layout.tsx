import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "سند | الحياة أسهل", description: "شبكة تعاون سودانية ذكية تربط الاحتياجات بالمهارات والفرص.", applicationName: "SANAD", icons: { icon: "/icon.svg", shortcut: "/icon.svg", apple: "/sanad-mark.svg" } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
