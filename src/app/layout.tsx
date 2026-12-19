import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "سند | معاً، الحياة أسهل", description: "شبكة تعاون سودانية ذكية تربط الاحتياجات بالمهارات والفرص.", applicationName: "SANAD" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
