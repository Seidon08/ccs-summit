import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { verifyFirebaseIdToken } from "@/lib/firebase-token";
import { isValidIntensityLevel, type IntensityLevel } from "@/lib/scoring";

function tsToMs(value: unknown, fallback = 0): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === "object" &&
    "seconds" in value &&
    typeof (value as { seconds: unknown }).seconds === "number"
  ) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return fallback;
}

export async function GET(request: Request) {
  const user = await verifyFirebaseIdToken(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const adminDb = getAdminDb();
  if (!adminDb) {
    return NextResponse.json({ error: "Firebase Admin not configured." }, { status: 503 });
  }

  try {
    const [awardsSnap, usersSnap, semestersSnap] = await Promise.all([
      adminDb.collection("pointAwards").get(),
      adminDb.collection("users").get(),
      adminDb.collection("semesters").get(),
    ]);

    const awards = awardsSnap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const lvl = Number(data.intensityLevel);
        return {
          id: d.id,
          kind:
            data.kind === "first_reporter_bonus"
              ? ("first_reporter_bonus" as const)
              : ("baseline" as const),
          issueId: String(data.issueId ?? ""),
          issueTitle: String(data.issueTitle ?? ""),
          locationLabel: String(data.locationLabel ?? ""),
          reportId: String(data.reportId ?? ""),
          studentUid: String(data.studentUid ?? ""),
          studentName:
            typeof data.studentName === "string" ? data.studentName : undefined,
          points: typeof data.points === "number" ? data.points : 0,
          intensityLevel: (isValidIntensityLevel(lvl) ? lvl : 1) as IntensityLevel,
          updatedAtMs: tsToMs(data.updatedAt ?? data.updatedAtMs, 0),
        };
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

    const entries = usersSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        uid: d.id,
        name:
          typeof data.name === "string" && data.name.trim()
            ? data.name.trim()
            : "Campus Contributor",
        baselinePoints: typeof data.baselinePoints === "number" ? data.baselinePoints : 0,
        bonusPoints: typeof data.bonusPoints === "number" ? data.bonusPoints : 0,
        totalPoints: typeof data.totalPoints === "number" ? data.totalPoints : 0,
        updatedAtMs: tsToMs(data.updatedAt ?? data.createdAtMs, 0),
      };
    });

    const semesters = semestersSnap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const rawWinners = Array.isArray(data.winners) ? data.winners : undefined;
        return {
          id: d.id,
          name: String(data.name ?? "Semester"),
          start: String(data.start ?? ""),
          end: String(data.end ?? ""),
          winners: rawWinners
            ? rawWinners
                .filter((w): w is Record<string, unknown> =>
                  Boolean(w && typeof w === "object"),
                )
                .map((w) => ({
                  uid: String(w.uid ?? w.id ?? ""),
                  name: String(w.name ?? "Campus Contributor"),
                  points: typeof w.points === "number" ? w.points : 0,
                }))
                .filter((w) => w.uid)
            : undefined,
        };
      })
      .sort((a, b) => a.start.localeCompare(b.start));

    return NextResponse.json({ awards, entries, semesters });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load leaderboard.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
