import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage, type FirebaseStorage } from "firebase/storage";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";

export const firebaseConfig: FirebaseOptions = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId,
);

let emulatorsConnected = false;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) {
    return null;
  }

  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;

  const auth = getAuth(app);
  connectEmulatorsIfEnabled(auth, null, null);
  return auth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;

  const db = getFirestore(app);
  connectEmulatorsIfEnabled(null, db, null);
  return db;
}

export function getFirebaseStorage(): FirebaseStorage | null {
  const app = getFirebaseApp();
  if (!app) return null;

  const storage = getStorage(app);
  connectEmulatorsIfEnabled(null, null, storage);
  return storage;
}

export async function getFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === "undefined") return null;

  const app = getFirebaseApp();
  if (!app || !firebaseConfig.measurementId) return null;

  const supported = await isSupported();
  return supported ? getAnalytics(app) : null;
}

function connectEmulatorsIfEnabled(
  auth: Auth | null,
  db: Firestore | null,
  storage: FirebaseStorage | null,
) {
  if (
    emulatorsConnected ||
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS !== "true" ||
    typeof window === "undefined"
  ) {
    return;
  }

  if (auth) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  if (db) {
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  if (storage) {
    connectStorageEmulator(storage, "127.0.0.1", 9199);
  }

  emulatorsConnected = Boolean(auth && db && storage);
}
