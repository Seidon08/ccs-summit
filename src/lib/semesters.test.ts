import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeSemesterWinners,
  computeStandings,
  termBounds,
  validateNewSemester,
} from "./semesters.ts";

describe("semester calendar and leaderboard standings", () => {
  it("validates semester date ranges and rejects overlaps", () => {
    const existing = [{ start: "2026-08-03", end: "2026-12-12" }];
    assert.ok(
      validateNewSemester(existing, {
        name: "Overlap Term",
        start: "2026-12-01",
        end: "2027-01-15",
      }),
    );
    assert.ok(
      validateNewSemester(existing, {
        name: "Backwards",
        start: "2027-05-01",
        end: "2027-01-01",
      }),
    );
    assert.equal(
      validateNewSemester(existing, {
        name: "2nd Semester",
        start: "2027-01-10",
        end: "2027-05-20",
      }),
      null,
    );
  });

  it("computes semester standings and tied winners within Asia/Manila bounds", () => {
    const term = { start: "2026-08-03", end: "2026-12-12" };
    const { start, end } = termBounds(term);

    const entries = [
      { uid: "ana", name: "Ana Reyes" },
      { uid: "ben", name: "Ben Cruz" },
      { uid: "cam", name: "Cam Lim" },
    ];

    const awards = [
      { studentUid: "ana", points: 20, updatedAtMs: start + 1_000 },
      { studentUid: "ana", points: 4, updatedAtMs: start + 2_000 },
      { studentUid: "ben", points: 24, updatedAtMs: start + 3_000 },
      { studentUid: "cam", points: 10, updatedAtMs: start + 4_000 },
      // After semester ended — excluded
      { studentUid: "cam", points: 50, updatedAtMs: end + 5_000 },
    ];

    const rows = computeStandings(awards, entries, term);
    assert.deepEqual(
      rows.map((r) => ({ uid: r.uid, points: r.points })),
      [
        { uid: "ana", points: 24 },
        { uid: "ben", points: 24 },
        { uid: "cam", points: 10 },
      ],
    );

    const winners = computeSemesterWinners(awards, entries, term);
    assert.deepEqual(
      winners.map((w) => w.uid),
      ["ana", "ben"],
    );
  });
});
