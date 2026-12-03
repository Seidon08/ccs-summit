import { cert, getApps, initializeApp, type ServiceAccount } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

function parseServiceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;

  try {
    const jsonText = raw.startsWith("{")
      ? raw
      : Buffer.from(raw, "base64").toString("utf8");
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;

    const projectId =
      typeof parsed.project_id === "string"
        ? parsed.project_id
        : typeof parsed.projectId === "string"
          ? parsed.projectId
          : undefined;
    const clientEmail =
      typeof parsed.client_email === "string"
        ? parsed.client_email
        : typeof parsed.clientEmail === "string"
          ? parsed.clientEmail
          : undefined;
    const privateKeyRaw =
      typeof parsed.private_key === "string"
        ? parsed.private_key
        : typeof parsed.privateKey === "string"
          ? parsed.privateKey
          : undefined;

    if (!projectId || !clientEmail || !privateKeyRaw) {
      return null;
    }

    return {
      projectId,
      clientEmail,
      privateKey: privateKeyRaw.replace(/\\n/g, "\n"),
    };
  } catch {
    return null;
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(parseServiceAccount());
}

export function getAdminDb(): Firestore | null {
  if (getApps().length > 0) {
    return getFirestore(getApps()[0]);
  }

  const serviceAccount = parseServiceAccount();
  if (!serviceAccount) {
    return null;
  }

  const app = initializeApp({
    credential: cert(serviceAccount),
  });
  return getFirestore(app);
}
