import { NextResponse } from "next/server";
import { isFirebaseConfigured } from "@/lib/firebase";

export function GET() {
  return NextResponse.json({
    status: "ok",
    project: "ccs-summit",
    firebaseConfigured: isFirebaseConfigured,
    firebaseProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null,
    blobConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    timestamp: new Date().toISOString(),
  });
}
