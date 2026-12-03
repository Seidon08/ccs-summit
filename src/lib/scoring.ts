export type IntensityLevel = 1 | 2 | 3 | 4 | 5;

export type IntensityIcon = "pencil" | "notebook" | "board" | "classroom" | "school";

export interface IntensityDefinition {
  level: IntensityLevel;
  severity: string;
  themeName: string;
  displayLabel: string;
  guidance: string;
  baselinePoints: number;
  firstReporterBonus: number;
  icon: IntensityIcon;
}

export const FIRST_REPORTER_BONUS_RATE = 0.2;

export const INTENSITY_RUBRIC: readonly IntensityDefinition[] = [
  {
    level: 1,
    severity: "Minor",
    themeName: "Pencil Level",
    displayLabel: "Minor — Pencil Level",
    guidance: "Minor inconvenience affecting a small number of students.",
    baselinePoints: 5,
    firstReporterBonus: 1,
    icon: "pencil",
  },
  {
    level: 2,
    severity: "Low",
    themeName: "Notebook Level",
    displayLabel: "Low — Notebook Level",
    guidance: "Noticeable facility issue that affects students' daily activities.",
    baselinePoints: 10,
    firstReporterBonus: 2,
    icon: "notebook",
  },
  {
    level: 3,
    severity: "Moderate",
    themeName: "Blackboard Level",
    displayLabel: "Moderate — Blackboard Level",
    guidance: "Major problem disrupting classes or shared facilities.",
    baselinePoints: 20,
    firstReporterBonus: 4,
    icon: "board",
  },
  {
    level: 4,
    severity: "High",
    themeName: "Classroom Level",
    displayLabel: "High — Classroom Level",
    guidance: "Serious issue affecting multiple classrooms or school services.",
    baselinePoints: 30,
    firstReporterBonus: 6,
    icon: "classroom",
  },
  {
    level: 5,
    severity: "Critical",
    themeName: "School Level",
    displayLabel: "Critical — School Level",
    guidance:
      "Critical issue affecting the wider school community and requiring urgent attention.",
    baselinePoints: 50,
    firstReporterBonus: 10,
    icon: "school",
  },
] as const;

export const INTENSITY_BY_LEVEL: Record<IntensityLevel, IntensityDefinition> = {
  1: INTENSITY_RUBRIC[0],
  2: INTENSITY_RUBRIC[1],
  3: INTENSITY_RUBRIC[2],
  4: INTENSITY_RUBRIC[3],
  5: INTENSITY_RUBRIC[4],
};

export function getIntensityDefinition(level: IntensityLevel): IntensityDefinition {
  return INTENSITY_BY_LEVEL[level];
}

export function isValidIntensityLevel(value: number): value is IntensityLevel {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export interface ApprovedReportContribution {
  reportId: string;
  studentUid: string;
  /** System-recorded timestamp (ms since epoch) when the report was submitted. */
  submittedAtMs: number;
}

export interface PointAwardRecord {
  id: string;
  kind: "baseline" | "first_reporter_bonus";
  issueId: string;
  reportId: string;
  studentUid: string;
  points: number;
  intensityLevel: IntensityLevel;
}

export interface StudentBalanceBreakdown {
  baselinePoints: number;
  bonusPoints: number;
  totalPoints: number;
}

export interface IssueRewardState {
  issueId: string;
  intensityLevel: IntensityLevel;
  distinctStudentCount: number;
  baselineAwards: Record<string, PointAwardRecord>;
  bonusAward: PointAwardRecord | null;
  studentTotals: Record<string, StudentBalanceBreakdown>;
  issueTotalPoints: number;
}

export interface StudentBalanceDelta {
  studentUid: string;
  baselineDelta: number;
  bonusDelta: number;
  totalDelta: number;
}

export function baselineAwardDocId(issueId: string, studentUid: string): string {
  return `baseline__${issueId}__${studentUid}`;
}

export function bonusAwardDocId(issueId: string): string {
  return `bonus__${issueId}`;
}

/**
 * Pure, deterministic reward reconciliation for an issue.
 *
 * Rules enforced:
 * - Each distinct student with at least one valid report on the issue earns
 *   the fixed baseline once (using their earliest valid submission).
 * - Exactly one first-reporter bonus (20% of baseline) becomes payable once
 *   at least 2 distinct students have valid reports linked to the issue.
 * - The bonus goes to the distinct student with the earliest system-recorded
 *   submittedAtMs (tie-broken by reportId for determinism).
 * - Approving an earlier submission later automatically transfers the bonus
 *   while preserving every student's baseline award.
 */
export function computeIssueRewardState(
  issueId: string,
  intensityLevel: IntensityLevel,
  approvedReports: readonly ApprovedReportContribution[],
): IssueRewardState {
  const def = getIntensityDefinition(intensityLevel);

  // Deduplicate by studentUid, keeping each student's earliest submission.
  const earliestByStudent = new Map<string, ApprovedReportContribution>();
  for (const report of approvedReports) {
    const existing = earliestByStudent.get(report.studentUid);
    if (
      !existing ||
      report.submittedAtMs < existing.submittedAtMs ||
      (report.submittedAtMs === existing.submittedAtMs &&
        report.reportId < existing.reportId)
    ) {
      earliestByStudent.set(report.studentUid, report);
    }
  }

  const orderedReporters = Array.from(earliestByStudent.values()).sort((a, b) => {
    if (a.submittedAtMs !== b.submittedAtMs) {
      return a.submittedAtMs - b.submittedAtMs;
    }
    return a.reportId.localeCompare(b.reportId);
  });

  const baselineAwards: Record<string, PointAwardRecord> = {};
  const studentTotals: Record<string, StudentBalanceBreakdown> = {};

  for (const reporter of orderedReporters) {
    const award: PointAwardRecord = {
      id: baselineAwardDocId(issueId, reporter.studentUid),
      kind: "baseline",
      issueId,
      reportId: reporter.reportId,
      studentUid: reporter.studentUid,
      points: def.baselinePoints,
      intensityLevel,
    };
    baselineAwards[reporter.studentUid] = award;
    studentTotals[reporter.studentUid] = {
      baselinePoints: def.baselinePoints,
      bonusPoints: 0,
      totalPoints: def.baselinePoints,
    };
  }

  let bonusAward: PointAwardRecord | null = null;
  if (orderedReporters.length >= 2) {
    const firstReporter = orderedReporters[0];
    bonusAward = {
      id: bonusAwardDocId(issueId),
      kind: "first_reporter_bonus",
      issueId,
      reportId: firstReporter.reportId,
      studentUid: firstReporter.studentUid,
      points: def.firstReporterBonus,
      intensityLevel,
    };

    const winnerTotals = studentTotals[firstReporter.studentUid];
    winnerTotals.bonusPoints = def.firstReporterBonus;
    winnerTotals.totalPoints = winnerTotals.baselinePoints + winnerTotals.bonusPoints;
  }

  const issueTotalPoints = Object.values(studentTotals).reduce(
    (sum, item) => sum + item.totalPoints,
    0,
  );

  return {
    issueId,
    intensityLevel,
    distinctStudentCount: orderedReporters.length,
    baselineAwards,
    bonusAward,
    studentTotals,
    issueTotalPoints,
  };
}

/**
 * Computes exact per-student point deltas between a previous reward state
 * and a newly reconciled reward state. Retries yield an empty delta array.
 */
export function diffIssueRewardStates(
  previous: IssueRewardState | null,
  next: IssueRewardState,
): StudentBalanceDelta[] {
  const allStudentUids = new Set<string>([
    ...Object.keys(previous?.studentTotals ?? {}),
    ...Object.keys(next.studentTotals),
  ]);

  const deltas: StudentBalanceDelta[] = [];
  for (const studentUid of allStudentUids) {
    const prev = previous?.studentTotals[studentUid] ?? {
      baselinePoints: 0,
      bonusPoints: 0,
      totalPoints: 0,
    };
    const curr = next.studentTotals[studentUid] ?? {
      baselinePoints: 0,
      bonusPoints: 0,
      totalPoints: 0,
    };

    const baselineDelta = curr.baselinePoints - prev.baselinePoints;
    const bonusDelta = curr.bonusPoints - prev.bonusPoints;
    const totalDelta = curr.totalPoints - prev.totalPoints;

    if (baselineDelta !== 0 || bonusDelta !== 0 || totalDelta !== 0) {
      deltas.push({ studentUid, baselineDelta, bonusDelta, totalDelta });
    }
  }

  return deltas;
}
