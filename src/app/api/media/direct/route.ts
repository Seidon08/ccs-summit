import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { getBlobToken } from "@/lib/blob-server";
import { verifyFirebaseIdToken } from "@/lib/firebase-token";

const MAX_DIRECT_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel serverless payload safe limit)

export async function POST(request: Request) {
  const token = getBlobToken();
  if (!token) {
    return NextResponse.json(
      {
        error:
          "Vercel Blob is not connected to this deployment yet. In Vercel, open Storage -> ccs-summit-evidence -> Projects -> Connect to ccs-summit (Production), then Redeploy.",
      },
      { status: 503 },
    );
  }

  const user = await verifyFirebaseIdToken(request);
  if (!user) {
    return NextResponse.json(
      { error: "Session expired or invalid. Please sign out and log back in." },
      { status: 401 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart upload." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No photo or video file attached." }, { status: 400 });
  }

  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  if (!isImage && !isVideo) {
    return NextResponse.json(
      { error: "Only photo or video files are allowed." },
      { status: 400 },
    );
  }

  if (file.size > MAX_DIRECT_BYTES) {
    return NextResponse.json(
      { error: "File exceeds direct upload limit; use multipart client upload." },
      { status: 413 },
    );
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
  const pathname = `evidence/${user.uid}/${Date.now()}-${safeName}`;

  try {
    const blob = await put(pathname, file, {
      access: "private",
      addRandomSuffix: true,
      contentType: file.type,
      token,
    });
    return NextResponse.json({
      url: blob.url,
      pathname: blob.pathname,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save file to Vercel Blob.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
