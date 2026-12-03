import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Silkscreen } from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import "./globals.css";

const pixelFont = Silkscreen({
  weight: ["400", "700"],
  variable: "--font-pixel",
  subsets: ["latin"],
  display: "swap",
});

const sansFont = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "CCS-SUMMIT — Campus Facility Reporting",
  description:
    "Mobile-first campus facility reporting system for CCS-SUMMIT. Report broken fixtures, track review status, and earn verified points.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "CCS-SUMMIT",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#10182B",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${pixelFont.variable} ${sansFont.variable}`}>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
