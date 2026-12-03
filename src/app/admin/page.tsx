import type { Metadata } from "next";
import { HarborApp } from "@/components/HarborApp";

export const metadata: Metadata = {
  title: "Admin Review — CCS-SUMMIT Campus Harbor",
  description:
    "Review campus facility reports, manage issues, schedule semesters, and audit or revoke AI-approved points.",
};

export default function AdminPage() {
  return <HarborApp initialPage="Admin review" />;
}
