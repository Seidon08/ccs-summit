import { NextResponse } from "next/server";
import { isFirebaseConfigured } from "@/lib/firebase";
import { isFirebaseAdminConfigured } from "@/lib/firebase-admin";

export function GET() {
  return NextResponse.json({
    status: "ok",
    project: "ccs-summit",
    firebaseConfigured: isFirebaseConfigured,
    firebaseProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null,
    blobConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    firebaseAdminConfigured: isFirebaseAdminConfigured(),
    timestamp: new Date().toISOString(),
  });
}
