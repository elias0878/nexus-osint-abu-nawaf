import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { ConfirmHost } from "@/components/ui";

export const metadata: Metadata = {
  title: "NEXUS OSINT — منصة الاستخبارات المفتوحة التلقائية",
  description: "منصة OSINT تلقائية: مسح الهويات والحسابات والأرشيف والبنية التحتية مع تقييم الصلة والتركيز.",
};

export const viewport: Viewport = { themeColor: "#030712" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="antialiased">
        {children}
        <ConfirmHost />
      </body>
    </html>
  );
}
