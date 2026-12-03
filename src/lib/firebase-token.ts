export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
}

/**
 * Verifies a Firebase Auth ID token using Firebase's official Identity Toolkit
 * lookup endpoint so server routes can authenticate signed-in students/admins
 * without requiring a separate service account key.
 */
export async function verifyFirebaseIdToken(
  request: Request,
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }

  const idToken = authHeader.slice("Bearer ".length).trim();
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!idToken || !apiKey) {
    return null;
  }

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        cache: "no-store",
      },
    );

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      users?: Array<{ localId?: string; email?: string }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) {
      return null;
    }

    return {
      uid: user.localId,
      email: user.email ?? null,
    };
  } catch {
    return null;
  }
}
