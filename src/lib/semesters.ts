import type {
  LeaderboardEntry,
  PointAwardDoc,
  SemesterDoc,
  SemesterWinner,
} from "./types";

export const DAY_MS = 86_400_000;

/**
 * Calendar dates are inclusive in the campus time zone (Asia/Manila, UTC+08:00).
 */
export function termBounds(term: Pick<SemesterDoc, "start" | "end">): {
  start: number;
  end: number;
} {
  return {
    start: Date.parse(`${term.start}T00:00:00+08:00`),
    end: Date.parse(`${term.end}T00:00:00+08:00`) + DAY_MS,
  };
}

export function validateNewSemester(
  existing: readonly Pick<SemesterDoc, "start" | "end">[],
  candidate: Pick<SemesterDoc, "name" | "start" | "end">,
): string | null {
  if (!candidate.name.trim()) {
    return "Enter a semester name.";
  }
  const bounds = termBounds(candidate);
  if (
    !Number.isFinite(bounds.start) ||
    !Number.isFinite(bounds.end) ||
    candidate.start > candidate.end
  ) {
    return "Enter valid start and end dates (start must be on or before end).";
  }
  if (existing.some((t) => t.start <= candidate.end && candidate.start <= t.end)) {
    return "Those dates overlap an existing semester.";
  }
  return null;
}

export function findActiveSemester(
  semesters: readonly SemesterDoc[],
  nowMs: number,
): SemesterDoc | undefined {
  return semesters.find((t) => {
    const b = termBounds(t);
    return b.start <= nowMs && nowMs < b.end;
  });
}

export function findEndedUnarchivedSemesters(
  semesters: readonly SemesterDoc[],
  nowMs: number,
): SemesterDoc[] {
  return semesters.filter((t) => !t.winners && termBounds(t).end <= nowMs);
}

/**
 * Computes leaderboard standings from real Firestore pointAwards + leaderboard names.
 * - If `term` is provided, counts awards whose updatedAtMs falls within `[term.start, term.end)`.
 * - If `term` is omitted (no semesters scheduled), computes all-time standings.
 * - Optional `beforeMs` excludes awards at or after `beforeMs` so the UI can show
 *   the score change from the latest approval.
 */
export function computeStandings(
  awards: readonly Pick<
    PointAwardDoc,
    "studentUid" | "studentName" | "points" | "updatedAtMs"
  >[],
  entries: readonly Pick<LeaderboardEntry, "uid" | "name">[],
  term?: Pick<SemesterDoc, "start" | "end">,
  beforeMs = Infinity,
): SemesterWinner[] {
  const bounds = term ? termBounds(term) : null;
  const upperBound = Math.min(beforeMs, bounds?.end ?? Infinity);
  const lowerBound = bounds?.start ?? -Infinity;

  const nameByUid = new Map<string, string>();
  for (const e of entries) {
    if (e.name.trim()) nameByUid.set(e.uid, e.name.trim());
  }

  const totals = new Map<string, number>();
  for (const award of awards) {
    if (award.studentName && !nameByUid.has(award.studentUid)) {
      nameByUid.set(award.studentUid, award.studentName);
    }
    if (award.updatedAtMs < lowerBound || award.updatedAtMs >= upperBound) {
      continue;
    }
    totals.set(
      award.studentUid,
      (totals.get(award.studentUid) ?? 0) + award.points,
    );
  }

  const rows: SemesterWinner[] = [];
  for (const [uid, points] of totals.entries()) {
    if (points <= 0) continue;
    rows.push({
      uid,
      name: nameByUid.get(uid) ?? "Campus Contributor",
      points,
    });
  }

  return rows.sort(
    (a, b) =>
      b.points - a.points ||
      a.name.localeCompare(b.name) ||
      a.uid.localeCompare(b.uid),
  );
}

/**
 * Computes all students tied for #1 in a semester for the Hall of Fame &
 * Most Contributor Award profile badge.
 */
export function computeSemesterWinners(
  awards: readonly Pick<
    PointAwardDoc,
    "studentUid" | "studentName" | "points" | "updatedAtMs"
  >[],
  entries: readonly Pick<LeaderboardEntry, "uid" | "name">[],
  term: Pick<SemesterDoc, "start" | "end">,
): SemesterWinner[] {
  const rows = computeStandings(awards, entries, term);
  if (rows.length === 0) return [];
  const topScore = rows[0].points;
  return rows.filter((r) => r.points === topScore);
}
