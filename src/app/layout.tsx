import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Campus Harbor | CCS-SUMMIT",
  description: "Report campus facility issues and track your contributions.",
  icons: { icon: "/art/lighthouse.png" },
  appleWebApp: { capable: true, title: "Campus Harbor" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#152434",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
