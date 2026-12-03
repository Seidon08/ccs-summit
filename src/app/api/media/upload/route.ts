import { NextResponse } from "next/server";
import { issueSignedToken } from "@vercel/blob";
import {
  handleUploadPresigned,
  type HandleUploadPresignedBody,
} from "@vercel/blob/client";
import { getBlobCommandOptions, isBlobConfigured } from "@/lib/blob-server";
import { verifyFirebaseIdToken } from "@/lib/firebase-token";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export async function POST(request: Request) {
  if (!isBlobConfigured()) {
    return NextResponse.json(
      {
        error:
          "Vercel Blob is not connected to this deployment yet. In Vercel, connect your Blob store to ccs-summit and Redeploy.",
      },
      { status: 503 },
    );
  }

  const body = (await request.json()) as HandleUploadPresignedBody;

  try {
    const jsonResponse = await handleUploadPresigned({
      body,
      request,
      getSignedToken: async (pathname) => {
        const user = await verifyFirebaseIdToken(request);
        if (!user) {
          throw new Error("Please sign in before uploading photo or video evidence.");
        }

        if (!pathname.startsWith(`evidence/${user.uid}/`)) {
          throw new Error("Invalid upload path for current student.");
        }

        const token = await issueSignedToken({
          pathname,
          operations: ["put"],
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
          ...getBlobCommandOptions(),
        });

        return {
          token,
          urlOptions: {
            addRandomSuffix: true,
          },
        };
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not authorize media upload.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
