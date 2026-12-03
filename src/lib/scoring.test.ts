import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  INTENSITY_RUBRIC,
  computeIssueRewardState,
  diffIssueRewardStates,
  type ApprovedReportContribution,
  type StudentBalanceBreakdown,
} from "./scoring.ts";

function applyDeltas(
  ledger: Record<string, StudentBalanceBreakdown>,
  previousReports: ApprovedReportContribution[],
  nextReports: ApprovedReportContribution[],
  issueId = "issue-sink-1",
  level: 1 | 2 | 3 | 4 | 5 = 3,
) {
  const prevState =
    previousReports.length === 0
      ? null
      : computeIssueRewardState(issueId, level, previousReports);
  const nextState = computeIssueRewardState(issueId, level, nextReports);
  const deltas = diffIssueRewardStates(prevState, nextState);

  for (const delta of deltas) {
    const current = ledger[delta.studentUid] ?? {
      baselinePoints: 0,
      bonusPoints: 0,
      totalPoints: 0,
    };
    ledger[delta.studentUid] = {
      baselinePoints: current.baselinePoints + delta.baselineDelta,
      bonusPoints: current.bonusPoints + delta.bonusDelta,
      totalPoints: current.totalPoints + delta.totalDelta,
    };
  }

  return { nextState, deltas };
}

describe("CCS-SUMMIT intensity rubric and reward rules", () => {
  it("defines exact fixed baseline and 20% first-reporter bonus for levels 1-5", () => {
    const expected = [
      { level: 1, severity: "Minor", themeName: "Pencil Level", baseline: 5, bonus: 1 },
      { level: 2, severity: "Low", themeName: "Notebook Level", baseline: 10, bonus: 2 },
      { level: 3, severity: "Moderate", themeName: "Blackboard Level", baseline: 20, bonus: 4 },
      { level: 4, severity: "High", themeName: "Classroom Level", baseline: 30, bonus: 6 },
      { level: 5, severity: "Critical", themeName: "School Level", baseline: 50, bonus: 10 },
    ];

    assert.equal(INTENSITY_RUBRIC.length, 5);
    for (const item of expected) {
      const entry = INTENSITY_RUBRIC.find((r) => r.level === item.level);
      assert.ok(entry);
      assert.equal(entry.severity, item.severity);
      assert.equal(entry.themeName, item.themeName);
      assert.equal(entry.baselinePoints, item.baseline);
      assert.equal(entry.firstReporterBonus, item.bonus);
      assert.equal(Math.round(entry.baselinePoints * 0.2), entry.firstReporterBonus);
    }
  });

  it("passes the Ana, Ben, Cam reverse-order approval acceptance test with idempotent retries", () => {
    const ana: ApprovedReportContribution = {
      reportId: "rep-ana",
      studentUid: "ana",
      submittedAtMs: 1_000,
    };
    const ben: ApprovedReportContribution = {
      reportId: "rep-ben",
      studentUid: "ben",
      submittedAtMs: 2_000,
    };
    const cam: ApprovedReportContribution = {
      reportId: "rep-cam",
      studentUid: "cam",
      submittedAtMs: 3_000,
    };

    const ledger: Record<string, StudentBalanceBreakdown> = {};

    // 1. Admin approves Cam first -> Cam has 20 (no bonus yet, only 1 distinct student)
    const step1 = applyDeltas(ledger, [], [cam]);
    assert.deepEqual(ledger.cam, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.equal(step1.nextState.bonusAward, null);
    assert.equal(step1.nextState.issueTotalPoints, 20);

    // 2. Admin approves Ben second -> Ben has 24 (20 + 4 bonus), Cam has 20
    const step2 = applyDeltas(ledger, [cam], [cam, ben]);
    assert.deepEqual(ledger.ben, { baselinePoints: 20, bonusPoints: 4, totalPoints: 24 });
    assert.deepEqual(ledger.cam, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.equal(step2.nextState.bonusAward?.studentUid, "ben");
    assert.equal(step2.nextState.issueTotalPoints, 44);

    // 3. Admin approves Ana third -> Bonus transfers from Ben to Ana!
    // Ana = 24, Ben = 20, Cam = 20, Issue total = 64
    const step3 = applyDeltas(ledger, [cam, ben], [cam, ben, ana]);
    assert.deepEqual(ledger.ana, { baselinePoints: 20, bonusPoints: 4, totalPoints: 24 });
    assert.deepEqual(ledger.ben, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.deepEqual(ledger.cam, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.equal(step3.nextState.bonusAward?.studentUid, "ana");
    assert.equal(step3.nextState.issueTotalPoints, 64);

    // 4. Retrying any approval leaves all balances completely unchanged
    const retry1 = applyDeltas(ledger, [cam, ben, ana], [cam, ben, ana, cam]);
    assert.equal(retry1.deltas.length, 0);
    const retry2 = applyDeltas(ledger, [cam, ben, ana], [cam, ben, ana, ben]);
    assert.equal(retry2.deltas.length, 0);
    const retry3 = applyDeltas(ledger, [cam, ben, ana], [cam, ben, ana, ana]);
    assert.equal(retry3.deltas.length, 0);

    assert.deepEqual(ledger.ana, { baselinePoints: 20, bonusPoints: 4, totalPoints: 24 });
    assert.deepEqual(ledger.ben, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.deepEqual(ledger.cam, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
  });

  it("does not double-count baseline or trigger bonus when the same student submits twice", () => {
    const reports: ApprovedReportContribution[] = [
      { reportId: "rep-1", studentUid: "ana", submittedAtMs: 1_000 },
      { reportId: "rep-2", studentUid: "ana", submittedAtMs: 5_000 },
    ];
    const state = computeIssueRewardState("issue-1", 2, reports);
    assert.equal(state.distinctStudentCount, 1);
    assert.equal(state.bonusAward, null);
    assert.deepEqual(state.studentTotals.ana, {
      baselinePoints: 10,
      bonusPoints: 0,
      totalPoints: 10,
    });
    assert.equal(state.issueTotalPoints, 10);
  });

  it("revokes baseline and transfers or removes the first-reporter bonus accurately", () => {
    const ana: ApprovedReportContribution = {
      reportId: "rep-ana",
      studentUid: "ana",
      submittedAtMs: 1_000,
    };
    const ben: ApprovedReportContribution = {
      reportId: "rep-ben",
      studentUid: "ben",
      submittedAtMs: 2_000,
    };
    const cam: ApprovedReportContribution = {
      reportId: "rep-cam",
      studentUid: "cam",
      submittedAtMs: 3_000,
    };

    const ledger: Record<string, StudentBalanceBreakdown> = {};

    // Start with Ana (24), Ben (20), Cam (20) on Blackboard Level (total 64)
    applyDeltas(ledger, [], [ana, ben, cam]);
    assert.deepEqual(ledger.ana, { baselinePoints: 20, bonusPoints: 4, totalPoints: 24 });
    assert.deepEqual(ledger.ben, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.deepEqual(ledger.cam, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });

    // Admin revokes Ana -> Ana drops to 0, bonus transfers to Ben (Ben=24, Cam=20, total=44)
    const afterRevokeAna = applyDeltas(ledger, [ana, ben, cam], [ben, cam]);
    assert.deepEqual(ledger.ana, { baselinePoints: 0, bonusPoints: 0, totalPoints: 0 });
    assert.deepEqual(ledger.ben, { baselinePoints: 20, bonusPoints: 4, totalPoints: 24 });
    assert.deepEqual(ledger.cam, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.equal(afterRevokeAna.nextState.bonusAward?.studentUid, "ben");
    assert.equal(afterRevokeAna.nextState.issueTotalPoints, 44);

    // Admin revokes Cam -> Cam drops to 0, only 1 reporter left so Ben's bonus is removed (Ben=20)
    const afterRevokeCam = applyDeltas(ledger, [ben, cam], [ben]);
    assert.deepEqual(ledger.cam, { baselinePoints: 0, bonusPoints: 0, totalPoints: 0 });
    assert.deepEqual(ledger.ben, { baselinePoints: 20, bonusPoints: 0, totalPoints: 20 });
    assert.equal(afterRevokeCam.nextState.bonusAward, null);
    assert.equal(afterRevokeCam.nextState.issueTotalPoints, 20);

    // Admin revokes Ben -> all points revoked (0)
    const afterRevokeBen = applyDeltas(ledger, [ben], []);
    assert.deepEqual(ledger.ben, { baselinePoints: 0, bonusPoints: 0, totalPoints: 0 });
    assert.equal(afterRevokeBen.nextState.issueTotalPoints, 0);
  });
});
