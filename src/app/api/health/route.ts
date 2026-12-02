import { NextResponse } from "next/server";
import { isFirebaseConfigured } from "@/lib/firebase";

export function GET() {
  return NextResponse.json({
    status: "ok",
    project: "ccs-summit",
    firebaseConfigured: isFirebaseConfigured,
    firebaseProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null,
    timestamp: new Date().toISOString(),
  });
}
