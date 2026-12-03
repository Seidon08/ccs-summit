import { NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { verifyFirebaseIdToken } from "@/lib/firebase-token";

function isVercelBlobUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".blob.vercel-storage.com")
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      { error: "Vercel Blob is not configured." },
      { status: 503 },
    );
  }

  const user = await verifyFirebaseIdToken(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: { url?: unknown };
  try {
    body = (await request.json()) as { url?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url || !isVercelBlobUrl(url)) {
    return NextResponse.json({ error: "Invalid Vercel Blob URL." }, { status: 400 });
  }

  try {
    await del(url);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to delete uploaded media.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
