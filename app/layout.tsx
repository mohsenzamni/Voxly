import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegistration } from "./pwa-registration";

export const metadata: Metadata = {
  title: "Voxly | دستیار صوتی فارسی",
  description: "یادداشت صوتی، تبدیل گفتار فارسی به متن و دستیار هوشمند",
  applicationName: "Voxly",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Voxly", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#f7f7ff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <a className="skip-link" href="#main-content">رفتن به محتوای اصلی</a>
        {children}
        <PwaRegistration />
      </body>
    </html>
  );
}
