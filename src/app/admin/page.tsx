import type { Metadata } from "next";
import { AdminPortal } from "@/components/AdminPortal";

export const metadata: Metadata = {
  title: "Admin Review Queue — CCS-SUMMIT",
  description:
    "Validate student facility reports, link issues, assign intensity levels, and manage campus priorities.",
};

export default function AdminPage() {
  return <AdminPortal />;
}
