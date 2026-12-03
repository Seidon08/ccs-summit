# CCS-SUMMIT — Campus Facility Reporting System

Mobile-first campus facility reporting system built for the **CCS-SUMMIT Hackathon** using **Next.js App Router**, **TypeScript**, **Vanilla CSS**, **Firebase (Auth, Firestore, Storage)**, **GitHub Actions**, and **Vercel**.

## Features

- **Student Accounts (`/`):** 5-field sign-up (Name, Student ID, Course/Program, Year Level, Password) and Student ID + Password login.
- **Mobile-First Reporting (`/`):** Photo or video evidence upload with progress indicator, separate observation time vs. authoritative server submission time, free-text normalized Building + Room/Area fields, and automatic draft preservation if upload fails.
- **Pixel-Art Night Campus Scene:** Midnight navy (`#10182B`), warm cream (`#FFF1D0`), and amber (`#FFC857`) seaside campus artwork with warm computer-lab windows and water reflections. Animated states for **Submitted** (`Report received.` — letter slips into bottle and sets out to sea), **Pending review** (drifting bottle restored on refresh), and **Approved & rewarded** (treasure floats up with actual points earned), plus static `prefers-reduced-motion` fallbacks.
- **Admin Review Queue (`/admin`):** Compact triage queue displaying evidence, description, observed/submitted times, location, **Students reporting this issue** (validated vs. pending separately), and **Recent issues at this location (past 30 days)**. Supports urgent prioritization, creating/linking issues, fixed 5-level intensity rubric (`Pencil`, `Notebook`, `Blackboard`, `Classroom`, `School`), atomic idempotent point awards with 20% first-reporter bonus transfer, and invalid report rejection (0 pts, report + Storage media deleted, brief student notice recorded).

## Firebase (Free Spark Plan) + Vercel Blob Setup

1. **Firebase Authentication:** Enable **Sign-in method -> Email/Password**.
2. **Firebase Firestore Database:** Create the `(default)` Firestore database and paste the contents of [`firestore.rules`](firestore.rules) into **Firestore -> Rules -> Publish**.
3. **Vercel Blob (No Billing Card Needed):** In Vercel, open your **`ccs-summit`** project -> **Storage** tab -> **Create Database** -> **Blob** -> connect it to `ccs-summit` (Vercel automatically sets `BLOB_READ_WRITE_TOKEN`).
4. **Create an Admin Account:**
   - In **Authentication -> Users**, add an admin user (e.g. `admin@ccs-summit.edu`) and copy its **User UID**.
   - In **Firestore Database**, create a document in collection `users` with Document ID = that **User UID**, and add fields:
     - `role` (string): `admin`
     - `name` (string): `Campus Admin`
     - `baselinePoints` (number): `0`
     - `bonusPoints` (number): `0`
     - `totalPoints` (number): `0`
5. **AI Auto-Approval (Gemini 2.5 Flash):** Add these two **Secret** (not Config!) environment variables in Vercel -> **Settings -> Environment Variables**:
   - `GEMINI_API_KEY`: Create a free API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: In Firebase Console -> **Project Settings -> Service accounts -> Generate new private key**, download the JSON file, and paste its full contents into Vercel as a **Secret**.
6. **Vercel Environment Variables:** Ensure all 7 `NEXT_PUBLIC_FIREBASE_*` **Config** variables, `BLOB_READ_WRITE_TOKEN`, and the 2 AI **Secret** variables are saved and redeployed. Verify all four flags are `true` at `/api/health`.

## First Working Demo Checklist

1. Register two students (e.g. `Ana` and `Ben`) on `/` and submit a photo/video report from each for the same fixture (`Ana` first, then `Ben`).
2. Sign in as the admin on `/admin`.
3. Approve `Ben`'s report first (create new `Moderate — Blackboard Level` issue -> `Ben` earns `20` pts).
4. Approve `Ana`'s report second (link to that same issue -> `Ana` earns `24` pts = `20` baseline + `4` first-reporter bonus; `Ben` stays `20` pts; issue total `44` pts).
5. Open the **Reviewed** tab on `/admin` and click **Retry Approval** to verify all balances stay unchanged.
6. Submit a separate invalid report and click **Reject & Delete (0 pts)** to confirm media + report are deleted and the student sees `Not approved (0 pts)`.
7. Refresh `/` on a phone-sized viewport to verify the restored pending/rewarded artwork and status.
