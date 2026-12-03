import { NextResponse } from "next/server";
import { getBlobAuthMode, isBlobConfigured } from "@/lib/blob-server";
import { isFirebaseConfigured } from "@/lib/firebase";
import { isFirebaseAdminConfigured } from "@/lib/firebase-admin";

export function GET() {
  return NextResponse.json({
    status: "ok",
    project: "ccs-summit",
    vercelEnv: process.env.VERCEL_ENV || "local",
    firebaseConfigured: isFirebaseConfigured,
    firebaseProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null,
    blobConfigured: isBlobConfigured(),
    blobAuthMode: getBlobAuthMode(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    firebaseAdminConfigured: isFirebaseAdminConfigured(),
    timestamp: new Date().toISOString(),
  });
}
