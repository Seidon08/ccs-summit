# CCS-SUMMIT

Barebones starter for the **CCS-SUMMIT Hackathon** built with **Next.js (App Router + TypeScript)**, **Firebase**, and **Vercel**, with PWA metadata ready to evolve into a mobile app later.

## Stack

- **Framework:** Next.js 16 (App Router, TypeScript, Vanilla CSS)
- **Backend / Services:** Firebase (`Auth`, `Firestore`, `Storage`, `Analytics`) in [`src/lib/firebase.ts`](src/lib/firebase.ts)
- **Hosting / API:** Vercel (`vercel.json`, `/api/health`)
- **Mobile Readiness:** Web App Manifest ([`src/app/manifest.ts`](src/app/manifest.ts)) + Capacitor-friendly structure
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) running lint, typecheck, and build

## 1. Local Setup

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local` with your Firebase Web App credentials from the **CCS-SUMMIT** project in the [Firebase Console](https://console.firebase.google.com/) (**Project Settings -> General -> Your apps -> Web app**), then run:

```bash
npm run dev
```

Visit `http://localhost:3000` (and `http://localhost:3000/api/health` to verify status).

## 2. Firebase Setup (`CCS-SUMMIT`)

1. Verify your exact Firebase Project ID in `.firebaserc` (Firebase sometimes appends a suffix like `ccs-summit-xxxxx`).
2. Enable the services you need in the Firebase Console (Authentication, Firestore Database, Storage).
3. Update `firestore.rules` and `storage.rules` before writing data (they default to deny-all for safety).
4. Optional local emulators:
   ```bash
   npx firebase-tools login
   npx firebase-tools emulators:start
   ```
   Set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true` in `.env.local` to point the app at local emulators.

## 3. Vercel Setup

1. Go to [vercel.com/new](https://vercel.com/new) and import **`Seidon08/ccs-summit`**.
2. Add the `NEXT_PUBLIC_FIREBASE_*` environment variables from `.env.example` under **Project Settings -> Environment Variables**.
3. Deploy — every push to `main` deploys to production and every PR gets a preview URL.

## 4. Turning the Website into a Mobile App Later

- **PWA (ready now):** `src/app/manifest.ts` and mobile viewport tags let users install the app straight to their home screen on iOS and Android.
- **Native App Store wrapper (Capacitor):** When ready to ship a native binary, install `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, and `@capacitor/android`, and point Capacitor at your deployed Vercel URL or static export.
