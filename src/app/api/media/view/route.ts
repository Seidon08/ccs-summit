import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";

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

export async function GET(request: NextRequest) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      { error: "Vercel Blob is not configured." },
      { status: 503 },
    );
  }

  const url = request.nextUrl.searchParams.get("url")?.trim() ?? "";
  if (!url || !isVercelBlobUrl(url)) {
    return NextResponse.json({ error: "Invalid media URL." }, { status: 400 });
  }

  try {
    const result = await get(url, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return NextResponse.json({ error: "Evidence not found." }, { status: 404 });
    }

    return new NextResponse(result.stream, {
      status: 200,
      headers: {
        "Content-Type": result.blob.contentType || "application/octet-stream",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not load evidence.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
