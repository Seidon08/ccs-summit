import type { IntensityLevel } from "./scoring";

export type UserRole = "student" | "admin";

export interface UserProfile {
  uid: string;
  role: UserRole;
  name: string;
  studentId: string;
  studentIdNormalized: string;
  courseProgram: string;
  yearLevel: string;
  baselinePoints: number;
  bonusPoints: number;
  totalPoints: number;
  createdAtMs: number;
}

export type ReportStatus = "pending" | "approved";

export type ApprovalSource = "ai" | "admin";

export interface AiReviewSummary {
  verdict: "valid" | "invalid" | "uncertain";
  confidence: number;
  suggestedIntensityLevel: IntensityLevel;
  suggestedIssueTitle: string;
  matchedIssueId: string | null;
  reason: string;
  model: string;
  reviewedAtMs: number;
}

export interface FacilityReport {
  id: string;
  studentUid: string;
  studentName: string;
  studentId: string;
  studentCourseProgram: string;
  studentYearLevel: string;
  building: string;
  roomArea: string;
  locationKey: string;
  locationLabel: string;
  description: string;
  /** Student-reported observation time (ISO datetime string / ms). */
  observedAtIso: string;
  observedAtMs: number;
  /** Authoritative system-recorded submission time (ms since epoch). */
  submittedAtMs: number;
  mediaUrl: string;
  mediaStoragePath: string;
  mediaType: "image" | "video";
  mediaFileName: string;
  status: ReportStatus;
  approvalSource: ApprovalSource | null;
  aiReview: AiReviewSummary | null;
  urgentFlag: boolean;
  issueId: string | null;
  issueTitle: string | null;
  intensityLevel: IntensityLevel | null;
  reviewedAtMs: number | null;
  reviewedBy: string | null;
}

export interface ApprovedReporterEntry {
  reportId: string;
  studentUid: string;
  studentName: string;
  studentId: string;
  submittedAtMs: number;
}

export type IssueStatus = "open" | "resolved";

export interface FacilityIssue {
  id: string;
  title: string;
  building: string;
  roomArea: string;
  locationKey: string;
  locationLabel: string;
  intensityLevel: IntensityLevel;
  status: IssueStatus;
  urgent: boolean;
  approvedReporters: Record<string, ApprovedReporterEntry>;
  distinctStudentCount: number;
  bonusWinnerUid: string | null;
  bonusWinnerName: string | null;
  bonusAmount: number;
  issueTotalPoints: number;
  validatedAtMs: number;
  updatedAtMs: number;
}

export interface PointAwardDoc {
  id: string;
  kind: "baseline" | "first_reporter_bonus";
  issueId: string;
  issueTitle: string;
  locationLabel: string;
  reportId: string;
  studentUid: string;
  points: number;
  intensityLevel: IntensityLevel;
  updatedAtMs: number;
}

export interface StudentNotice {
  id: string;
  studentUid: string;
  type: "rejected" | "revoked";
  locationLabel: string;
  observedAtIso: string;
  submittedAtMs: number;
  rejectedAtMs: number;
  pointsAwarded: 0;
  reason: string;
}

export interface ReportDraft {
  building: string;
  roomArea: string;
  observedAtLocal: string;
  description: string;
}

const STUDENT_EMAIL_DOMAIN = "students.ccs-summit.local";

export function normalizeStudentId(studentId: string): string {
  return studentId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function studentIdToAuthEmail(studentId: string): string {
  const normalized = normalizeStudentId(studentId);
  if (!normalized) {
    throw new Error("Please enter a valid Student ID.");
  }
  return `${normalized}@${STUDENT_EMAIL_DOMAIN}`;
}

export function resolveLoginIdentifierToEmail(identifier: string): string {
  const trimmed = identifier.trim();
  if (!trimmed) {
    throw new Error("Please enter your Student ID or email.");
  }
  if (trimmed.includes("@")) {
    return trimmed.toLowerCase();
  }
  return studentIdToAuthEmail(trimmed);
}
