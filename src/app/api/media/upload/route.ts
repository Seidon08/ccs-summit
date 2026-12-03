import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { verifyFirebaseIdToken } from "@/lib/firebase-token";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export async function POST(request: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      {
        error:
          "Vercel Blob is not connected yet. In Vercel, open Storage -> Create Database -> Blob and connect it to this project.",
      },
      { status: 503 },
    );
  }

  const body = (await request.json()) as HandleUploadBody;

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const user = await verifyFirebaseIdToken(request);
        if (!user) {
          throw new Error("Please sign in before uploading photo or video evidence.");
        }

        if (!pathname.startsWith(`evidence/${user.uid}/`)) {
          throw new Error("Invalid upload path for current student.");
        }

        return {
          allowedContentTypes: [
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
            "image/heic",
            "image/heif",
            "video/mp4",
            "video/webm",
            "video/quicktime",
            "video/3gpp",
          ],
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ uid: user.uid }),
        };
      },
      onUploadCompleted: async () => {
        // Report document is written atomically by the client immediately after upload completes.
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not authorize media upload.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
