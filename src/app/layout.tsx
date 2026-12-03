import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/components/AuthProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "CCS-SUMMIT — Campus Harbor",
  description:
    "Mobile-first campus facility reporting system for CCS-SUMMIT. Report issues, track review, climb the semester leaderboard, and earn verified points.",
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
  themeColor: "#142532",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
