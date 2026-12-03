import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { uploadPresigned } from "@vercel/blob/client";
import { getFirebaseAuth, getFirebaseDb } from "./firebase";
import { buildLocationKey, formatLocationLabel } from "./location";
import {
  baselineAwardDocId,
  bonusAwardDocId,
  computeIssueRewardState,
  diffIssueRewardStates,
  isValidIntensityLevel,
  type ApprovedReportContribution,
  type IntensityLevel,
} from "./scoring";
import {
  computeSemesterWinners,
  findEndedUnarchivedSemesters,
  validateNewSemester,
} from "./semesters";
import {
  inferReportIcon,
  normalizeStudentId,
  resolveLoginIdentifierToEmail,
  studentIdToAuthEmail,
  type AiReviewSummary,
  type ApprovedReporterEntry,
  type FacilityIssue,
  type FacilityReport,
  type IssueStatus,
  type LeaderboardEntry,
  type PointAwardDoc,
  type ReportIcon,
  type SemesterDoc,
  type SemesterWinner,
  type StudentNotice,
  type UserProfile,
} from "./types";

const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB

function requireServices() {
  const auth = getFirebaseAuth();
  const db = getFirebaseDb();
  if (!auth || !db) {
    throw new Error(
      "Firebase is not configured yet. Add the NEXT_PUBLIC_FIREBASE_* environment variables in Vercel.",
    );
  }
  return { auth, db };
}

async function deleteBlobMedia(url: string, idToken: string): Promise<void> {
  if (!url || !url.includes(".blob.vercel-storage.com")) {
    return;
  }
  const response = await fetch("/api/media/delete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ url }),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || "Failed to delete uploaded evidence from Vercel Blob.");
  }
}

function timestampToMs(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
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

export function mapFirebaseError(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code: unknown }).code);
    switch (code) {
      case "auth/email-already-in-use":
        return "That Student ID is already registered. Try logging in instead.";
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "Incorrect Student ID/email or password.";
      case "auth/weak-password":
        return "Password must be at least 6 characters.";
      case "auth/invalid-email":
        return "Please enter a valid Student ID or email.";
      case "auth/operation-not-allowed":
        return "Email/Password sign-in is not enabled yet in Firebase Authentication.";
      case "auth/too-many-requests":
        return "Too many login attempts. Please wait a moment and try again.";
      case "permission-denied":
      case "storage/unauthorized":
        return "Permission denied by Firebase Security Rules. Verify firestore.rules and storage.rules are published.";
      case "storage/retry-limit-exceeded":
      case "storage/canceled":
        return "Media upload was interrupted. Your draft has been kept — please try again.";
      default:
        break;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export interface StudentSignUpInput {
  name: string;
  studentId: string;
  courseProgram: string;
  yearLevel: string;
  password: string;
}

export async function signUpStudent(input: StudentSignUpInput): Promise<UserProfile> {
  const { auth, db } = requireServices();

  const name = input.name.trim();
  const studentId = input.studentId.trim();
  const courseProgram = input.courseProgram.trim();
  const yearLevel = input.yearLevel.trim();
  const password = input.password;

  if (!name || !studentId || !courseProgram || !yearLevel || !password) {
    throw new Error("All five sign-up fields are required.");
  }
  if (password.length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }

  const email = studentIdToAuthEmail(studentId);
  const studentIdNormalized = normalizeStudentId(studentId);

  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(credential.user, { displayName: name });

  const nowMs = Date.now();
  const profileData = {
    uid: credential.user.uid,
    role: "student" as const,
    name,
    studentId,
    studentIdNormalized,
    courseProgram,
    yearLevel,
    baselinePoints: 0,
    bonusPoints: 0,
    totalPoints: 0,
    createdAt: serverTimestamp(),
    createdAtMs: nowMs,
  };

  await setDoc(doc(db, "users", credential.user.uid), profileData);
  await setDoc(doc(db, "leaderboard", credential.user.uid), {
    uid: credential.user.uid,
    name,
    baselinePoints: 0,
    bonusPoints: 0,
    totalPoints: 0,
    updatedAt: serverTimestamp(),
    updatedAtMs: nowMs,
  }).catch(() => {});

  return {
    uid: credential.user.uid,
    role: "student",
    name,
    studentId,
    studentIdNormalized,
    courseProgram,
    yearLevel,
    baselinePoints: 0,
    bonusPoints: 0,
    totalPoints: 0,
    createdAtMs: nowMs,
  };
}

export async function loginWithIdentifier(identifier: string, password: string): Promise<void> {
  const { auth } = requireServices();
  const email = resolveLoginIdentifierToEmail(identifier);
  await signInWithEmailAndPassword(auth, email, password);
}

export async function logoutCurrentUser(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}

function parseUserProfile(uid: string, data: Record<string, unknown>): UserProfile {
  return {
    uid,
    role: data.role === "admin" ? "admin" : "student",
    name: typeof data.name === "string" && data.name.trim() ? data.name : "Campus User",
    studentId: typeof data.studentId === "string" ? data.studentId : "",
    studentIdNormalized:
      typeof data.studentIdNormalized === "string" ? data.studentIdNormalized : "",
    courseProgram: typeof data.courseProgram === "string" ? data.courseProgram : "",
    yearLevel: typeof data.yearLevel === "string" ? data.yearLevel : "",
    baselinePoints: typeof data.baselinePoints === "number" ? data.baselinePoints : 0,
    bonusPoints: typeof data.bonusPoints === "number" ? data.bonusPoints : 0,
    totalPoints: typeof data.totalPoints === "number" ? data.totalPoints : 0,
    createdAtMs: timestampToMs(data.createdAt ?? data.createdAtMs, 0),
  };
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData(null);
    return () => {};
  }

  return onSnapshot(
    doc(db, "users", uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(parseUserProfile(snap.id, snap.data() as Record<string, unknown>));
    },
    (err) => {
      onError?.(err);
    },
  );
}

export interface SubmitReportInput {
  student: UserProfile;
  title?: string;
  building: string;
  roomArea: string;
  description: string;
  observedAtIso: string;
  file: File;
  onUploadProgress?: (percent: number) => void;
}

export async function submitFacilityReport(
  input: SubmitReportInput,
): Promise<{ reportId: string }> {
  const { auth, db } = requireServices();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in again before submitting a report.");
  }

  const building = input.building.trim();
  const roomArea = input.roomArea.trim();
  const description = input.description.trim();
  const rawTitle = input.title?.trim() ?? "";
  const title = rawTitle || description.slice(0, 60) || `${building} issue`;

  if (!building || !roomArea) {
    throw new Error("Please enter both the building and room/area.");
  }
  if (!description) {
    throw new Error("Please add a brief description of the problem.");
  }
  if (!input.observedAtIso) {
    throw new Error("Please select when you observed the problem.");
  }

  const observedAtMs = Date.parse(input.observedAtIso);
  if (Number.isNaN(observedAtMs)) {
    throw new Error("Please enter a valid observation date and time.");
  }

  const isImage = input.file.type.startsWith("image/");
  const isVideo = input.file.type.startsWith("video/");
  if (!isImage && !isVideo) {
    throw new Error("Please attach a photo or video file.");
  }
  if (input.file.size > MAX_MEDIA_BYTES) {
    throw new Error("File is too large. Please keep photo/video evidence under 50 MB.");
  }

  const idToken = await currentUser.getIdToken();
  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
  const mediaStoragePath = `evidence/${input.student.uid}/${Date.now()}-${safeName}`;

  let mediaUrl = "";
  let savedPathname = mediaStoragePath;

  if (input.file.size <= 4 * 1024 * 1024) {
    // Fast 1-step server upload for photos & short clips <= 4 MB (avoids client-token handshake)
    input.onUploadProgress?.(20);
    const formData = new FormData();
    formData.append("file", input.file);

    const uploadRes = await fetch("/api/media/direct", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: formData,
    });

    if (!uploadRes.ok) {
      const payload = (await uploadRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        payload.error ||
          `Evidence upload failed (HTTP ${uploadRes.status}). Check that Vercel Blob is connected to Production.`,
      );
    }

    const uploaded = (await uploadRes.json()) as { url: string; pathname: string };
    mediaUrl = uploaded.url;
    savedPathname = uploaded.pathname;
    input.onUploadProgress?.(100);
  } else {
    // Multipart presigned upload for large videos (4 MB – 50 MB), OIDC-compatible
    try {
      const blob = await uploadPresigned(mediaStoragePath, input.file, {
        access: "private",
        handleUploadUrl: "/api/media/upload",
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        multipart: true,
        onUploadProgress: ({ percentage }) => {
          input.onUploadProgress?.(Math.round(percentage));
        },
      });
      mediaUrl = blob.url;
      savedPathname = blob.pathname;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("presigned") || msg.toLowerCase().includes("token")) {
        throw new Error(
          "Could not authorize large video upload. Check that Vercel Blob is connected to ccs-summit and redeployed.",
        );
      }
      throw err;
    }
  }

  const locationKey = buildLocationKey(building, roomArea);
  const locationLabel = formatLocationLabel(building, roomArea);
  const icon = inferReportIcon(title, description, locationLabel);

  try {
    const docRef = await addDoc(collection(db, "reports"), {
      studentUid: input.student.uid,
      studentName: input.student.name,
      studentId: input.student.studentId,
      studentCourseProgram: input.student.courseProgram,
      studentYearLevel: input.student.yearLevel,
      title,
      icon,
      building,
      roomArea,
      locationKey,
      locationLabel,
      description,
      observedAtIso: input.observedAtIso,
      observedAtMs,
      submittedAt: serverTimestamp(),
      submittedAtClientMs: Date.now(),
      mediaUrl,
      mediaStoragePath: savedPathname,
      mediaType: isVideo ? "video" : "image",
      mediaFileName: input.file.name,
      status: "pending",
      approvalSource: null,
      aiReview: null,
      urgentFlag: false,
      issueId: null,
      issueTitle: null,
      intensityLevel: null,
      reviewedAt: null,
      reviewedBy: null,
    });

    return { reportId: docRef.id };
  } catch (err) {
    // Roll back uploaded media if saving the Firestore report fails
    await deleteBlobMedia(mediaUrl, idToken).catch(() => {});
    throw err;
  }
}

export interface AiReviewCallResult {
  outcome: "auto_approved" | "needs_admin" | "already_approved" | "skipped" | "deleted";
  verdict?: "valid" | "invalid" | "uncertain";
  confidence?: number;
  issueTitle?: string;
  intensityLevel?: IntensityLevel;
  reason?: string;
}

export async function triggerAiReview(reportId: string): Promise<AiReviewCallResult> {
  const { auth } = requireServices();
  const user = auth.currentUser;
  if (!user) {
    return { outcome: "skipped", reason: "Not signed in." };
  }

  const idToken = await user.getIdToken();
  const response = await fetch("/api/ai/review", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ reportId }),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    return {
      outcome: "needs_admin",
      reason: payload.error || "AI review unavailable; queued for human admin.",
    };
  }

  return (await response.json()) as AiReviewCallResult;
}

function parseAiReview(value: unknown): AiReviewSummary | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const lvl = Number(raw.suggestedIntensityLevel);
  return {
    verdict:
      raw.verdict === "valid" || raw.verdict === "invalid" ? raw.verdict : "uncertain",
    confidence: typeof raw.confidence === "number" ? raw.confidence : 0,
    suggestedIntensityLevel: isValidIntensityLevel(lvl) ? lvl : 2,
    suggestedIssueTitle: String(raw.suggestedIssueTitle ?? ""),
    matchedIssueId: typeof raw.matchedIssueId === "string" ? raw.matchedIssueId : null,
    reason: String(raw.reason ?? ""),
    model: String(raw.model ?? "gemini-2.5-flash"),
    reviewedAtMs: timestampToMs(raw.reviewedAtMs, 0),
  };
}

function parseReportIcon(
  value: unknown,
  title: string,
  description: string,
  location: string,
): ReportIcon {
  if (value === "faucet" || value === "lamp" || value === "chair" || value === "bottle") {
    return value;
  }
  return inferReportIcon(title, description, location);
}

function parseReportDoc(id: string, data: Record<string, unknown>): FacilityReport {
  const intensityRaw = Number(data.intensityLevel);
  const locationLabel = String(data.locationLabel ?? "");
  const description = String(data.description ?? "");
  const title =
    typeof data.title === "string" && data.title.trim()
      ? data.title.trim()
      : typeof data.issueTitle === "string" && data.issueTitle.trim()
        ? data.issueTitle.trim()
        : description.slice(0, 56) || locationLabel || "Facility report";

  return {
    id,
    studentUid: String(data.studentUid ?? ""),
    studentName: String(data.studentName ?? "Student"),
    studentId: String(data.studentId ?? ""),
    studentCourseProgram: String(data.studentCourseProgram ?? ""),
    studentYearLevel: String(data.studentYearLevel ?? ""),
    title,
    icon: parseReportIcon(data.icon, title, description, locationLabel),
    building: String(data.building ?? ""),
    roomArea: String(data.roomArea ?? ""),
    locationKey: String(data.locationKey ?? ""),
    locationLabel,
    description,
    observedAtIso: String(data.observedAtIso ?? ""),
    observedAtMs: timestampToMs(data.observedAtMs, 0),
    submittedAtMs: timestampToMs(data.submittedAt, timestampToMs(data.submittedAtClientMs, 0)),
    mediaUrl: String(data.mediaUrl ?? ""),
    mediaStoragePath: String(data.mediaStoragePath ?? ""),
    mediaType: data.mediaType === "video" ? "video" : "image",
    mediaFileName: String(data.mediaFileName ?? "evidence"),
    status: data.status === "approved" ? "approved" : "pending",
    approvalSource:
      data.approvalSource === "ai"
        ? "ai"
        : data.approvalSource === "admin"
          ? "admin"
          : null,
    aiReview: parseAiReview(data.aiReview),
    urgentFlag: Boolean(data.urgentFlag),
    issueId: typeof data.issueId === "string" ? data.issueId : null,
    issueTitle: typeof data.issueTitle === "string" ? data.issueTitle : null,
    intensityLevel: isValidIntensityLevel(intensityRaw) ? intensityRaw : null,
    reviewedAtMs: data.reviewedAt ? timestampToMs(data.reviewedAt, 0) : null,
    reviewedBy: typeof data.reviewedBy === "string" ? data.reviewedBy : null,
  };
}

function parseIssueDoc(id: string, data: Record<string, unknown>): FacilityIssue {
  const intensityRaw = Number(data.intensityLevel);
  const intensityLevel: IntensityLevel = isValidIntensityLevel(intensityRaw)
    ? intensityRaw
    : 1;
  const approvedReporters =
    data.approvedReporters && typeof data.approvedReporters === "object"
      ? (data.approvedReporters as Record<string, ApprovedReporterEntry>)
      : {};

  return {
    id,
    title: String(data.title ?? "Facility Issue"),
    building: String(data.building ?? ""),
    roomArea: String(data.roomArea ?? ""),
    locationKey: String(data.locationKey ?? ""),
    locationLabel: String(data.locationLabel ?? ""),
    intensityLevel,
    status: data.status === "resolved" ? "resolved" : "open",
    urgent: Boolean(data.urgent),
    approvedReporters,
    distinctStudentCount:
      typeof data.distinctStudentCount === "number"
        ? data.distinctStudentCount
        : Object.keys(approvedReporters).length,
    bonusWinnerUid: typeof data.bonusWinnerUid === "string" ? data.bonusWinnerUid : null,
    bonusWinnerName: typeof data.bonusWinnerName === "string" ? data.bonusWinnerName : null,
    bonusAmount: typeof data.bonusAmount === "number" ? data.bonusAmount : 0,
    issueTotalPoints: typeof data.issueTotalPoints === "number" ? data.issueTotalPoints : 0,
    validatedAtMs: timestampToMs(data.validatedAt ?? data.validatedAtMs, 0),
    updatedAtMs: timestampToMs(data.updatedAt ?? data.updatedAtMs, 0),
  };
}

function parseAwardDoc(id: string, data: Record<string, unknown>): PointAwardDoc {
  const intensityRaw = Number(data.intensityLevel);
  return {
    id,
    kind: data.kind === "first_reporter_bonus" ? "first_reporter_bonus" : "baseline",
    issueId: String(data.issueId ?? ""),
    issueTitle: String(data.issueTitle ?? ""),
    locationLabel: String(data.locationLabel ?? ""),
    reportId: String(data.reportId ?? ""),
    studentUid: String(data.studentUid ?? ""),
    studentName:
      typeof data.studentName === "string" && data.studentName.trim()
        ? data.studentName.trim()
        : undefined,
    points: typeof data.points === "number" ? data.points : 0,
    intensityLevel: isValidIntensityLevel(intensityRaw) ? intensityRaw : 1,
    updatedAtMs: timestampToMs(data.updatedAt ?? data.updatedAtMs, 0),
  };
}

function parseNoticeDoc(id: string, data: Record<string, unknown>): StudentNotice {
  return {
    id,
    studentUid: String(data.studentUid ?? ""),
    type: data.type === "revoked" ? "revoked" : "rejected",
    locationLabel: String(data.locationLabel ?? "Campus location"),
    observedAtIso: String(data.observedAtIso ?? ""),
    submittedAtMs: timestampToMs(data.submittedAtMs, 0),
    rejectedAtMs: timestampToMs(data.rejectedAt ?? data.rejectedAtMs, 0),
    pointsAwarded: 0,
    reason: String(data.reason ?? "Report was not approved after admin review."),
  };
}

export function subscribeStudentReports(
  studentUid: string,
  onData: (reports: FacilityReport[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, "reports"), where("studentUid", "==", studentUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseReportDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export function subscribeStudentAwards(
  studentUid: string,
  onData: (awards: PointAwardDoc[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, "pointAwards"), where("studentUid", "==", studentUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseAwardDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export function subscribeStudentNotices(
  studentUid: string,
  onData: (notices: StudentNotice[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, "studentNotices"), where("studentUid", "==", studentUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseNoticeDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.rejectedAtMs - a.rejectedAtMs);
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export async function dismissStudentNotice(noticeId: string): Promise<void> {
  const { db } = requireServices();
  await deleteDoc(doc(db, "studentNotices", noticeId));
}

export function subscribeAllReports(
  onData: (reports: FacilityReport[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, "reports"), orderBy("submittedAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        parseReportDoc(d.id, d.data() as Record<string, unknown>),
      );
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export function subscribeAllIssues(
  onData: (issues: FacilityIssue[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, "issues"),
    (snap) => {
      const list = snap.docs
        .map((d) => parseIssueDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export interface ApproveReportInput {
  reportId: string;
  adminUid: string;
  mode: "new" | "existing";
  existingIssueId?: string;
  newIssueTitle?: string;
  intensityLevel: IntensityLevel;
  urgent?: boolean;
}

export interface ApproveReportResult {
  alreadyApproved: boolean;
  issueId: string;
  issueTitle: string;
  distinctStudentCount: number;
  bonusWinnerName: string | null;
  bonusTransferredFrom: string | null;
  issueTotalPoints: number;
}

/**
 * Atomic, idempotent Firestore transaction to approve a student report,
 * link it to an existing or new facility issue, and award/reconcile fixed
 * baseline + first-reporter bonus points.
 */
export async function approveReportTransaction(
  input: ApproveReportInput,
): Promise<ApproveReportResult> {
  const { db } = requireServices();

  if (!isValidIntensityLevel(input.intensityLevel)) {
    throw new Error("Please select an intensity level between 1 and 5.");
  }

  const reportRef = doc(db, "reports", input.reportId);

  return runTransaction(db, async (tx) => {
    const reportSnap = await tx.get(reportRef);
    if (!reportSnap.exists()) {
      throw new Error("Report was not found (it may have been deleted).");
    }

    const reportRaw = reportSnap.data() as Record<string, unknown>;
    const report = parseReportDoc(reportSnap.id, reportRaw);

    // Idempotent guard: retrying an already-approved report leaves all balances unchanged.
    if (report.status === "approved" && report.issueId) {
      const existingIssueSnap = await tx.get(doc(db, "issues", report.issueId));
      const existingIssue = existingIssueSnap.exists()
        ? parseIssueDoc(
            existingIssueSnap.id,
            existingIssueSnap.data() as Record<string, unknown>,
          )
        : null;
      return {
        result: {
          alreadyApproved: true,
          issueId: report.issueId,
          issueTitle: existingIssue?.title ?? report.issueTitle ?? "Validated issue",
          distinctStudentCount: existingIssue?.distinctStudentCount ?? 1,
          bonusWinnerName: existingIssue?.bonusWinnerName ?? null,
          bonusTransferredFrom: null,
          issueTotalPoints: existingIssue?.issueTotalPoints ?? 0,
        },
        leaderboardUpdates: [] as Array<{
          uid: string;
          name: string;
          baselinePoints: number;
          bonusPoints: number;
          totalPoints: number;
        }>,
      };
    }

    let issueRef = doc(collection(db, "issues"));
    let existingIssue: FacilityIssue | null = null;

    if (input.mode === "existing") {
      if (!input.existingIssueId) {
        throw new Error("Select an existing issue to link this report to.");
      }
      issueRef = doc(db, "issues", input.existingIssueId);
      const issueSnap = await tx.get(issueRef);
      if (!issueSnap.exists()) {
        throw new Error("The selected issue no longer exists.");
      }
      existingIssue = parseIssueDoc(
        issueSnap.id,
        issueSnap.data() as Record<string, unknown>,
      );
    }

    const issueTitle =
      input.mode === "existing" && existingIssue
        ? existingIssue.title
        : (input.newIssueTitle?.trim() || `${report.locationLabel} facility issue`);

    const effectiveIntensity: IntensityLevel = input.intensityLevel;

    // Authoritative system-recorded submission time
    const submittedAtMs = timestampToMs(
      reportRaw.submittedAt,
      timestampToMs(reportRaw.submittedAtClientMs, Date.now()),
    );

    const prevReporters: Record<string, ApprovedReporterEntry> =
      existingIssue ? { ...existingIssue.approvedReporters } : {};

    const prevContributions: ApprovedReportContribution[] = Object.values(
      prevReporters,
    ).map((entry) => ({
      reportId: entry.reportId,
      studentUid: entry.studentUid,
      submittedAtMs: entry.submittedAtMs,
    }));

    const previousState =
      existingIssue && prevContributions.length > 0
        ? computeIssueRewardState(
            existingIssue.id,
            existingIssue.intensityLevel,
            prevContributions,
          )
        : null;

    // Merge the newly approved student's earliest valid submission for this issue
    const nextReporters: Record<string, ApprovedReporterEntry> = { ...prevReporters };
    const existingForStudent = nextReporters[report.studentUid];
    if (
      !existingForStudent ||
      submittedAtMs < existingForStudent.submittedAtMs ||
      (submittedAtMs === existingForStudent.submittedAtMs &&
        report.id < existingForStudent.reportId)
    ) {
      nextReporters[report.studentUid] = {
        reportId: report.id,
        studentUid: report.studentUid,
        studentName: report.studentName,
        studentId: report.studentId,
        submittedAtMs,
      };
    }

    const nextContributions: ApprovedReportContribution[] = Object.values(
      nextReporters,
    ).map((entry) => ({
      reportId: entry.reportId,
      studentUid: entry.studentUid,
      submittedAtMs: entry.submittedAtMs,
    }));

    const nextState = computeIssueRewardState(
      issueRef.id,
      effectiveIntensity,
      nextContributions,
    );

    const deltas = diffIssueRewardStates(previousState, nextState);

    // Firestore transactions require all reads before any writes.
    const userSnaps = new Map<string, Record<string, unknown>>();
    for (const delta of deltas) {
      const uSnap = await tx.get(doc(db, "users", delta.studentUid));
      if (uSnap.exists()) {
        userSnaps.set(delta.studentUid, uSnap.data() as Record<string, unknown>);
      }
    }

    const nowMs = Date.now();
    const bonusWinnerEntry = nextState.bonusAward
      ? nextReporters[nextState.bonusAward.studentUid]
      : null;

    const prevBonusUid = previousState?.bonusAward?.studentUid ?? null;
    const nextBonusUid = nextState.bonusAward?.studentUid ?? null;
    const bonusTransferredFrom =
      prevBonusUid && nextBonusUid && prevBonusUid !== nextBonusUid
        ? (prevReporters[prevBonusUid]?.studentName ?? prevBonusUid)
        : null;

    const issueLocationBuilding = existingIssue ? existingIssue.building : report.building;
    const issueLocationRoom = existingIssue ? existingIssue.roomArea : report.roomArea;
    const issueLocationKey = existingIssue ? existingIssue.locationKey : report.locationKey;
    const issueLocationLabel = existingIssue
      ? existingIssue.locationLabel
      : report.locationLabel;

    // 1. Update report status
    tx.update(reportRef, {
      status: "approved",
      approvalSource: "admin",
      issueId: issueRef.id,
      issueTitle,
      intensityLevel: effectiveIntensity,
      reviewedAt: serverTimestamp(),
      reviewedBy: input.adminUid,
    });

    // 2. Create or update issue document
    tx.set(
      issueRef,
      {
        title: issueTitle,
        building: issueLocationBuilding,
        roomArea: issueLocationRoom,
        locationKey: issueLocationKey,
        locationLabel: issueLocationLabel,
        intensityLevel: effectiveIntensity,
        status: existingIssue ? existingIssue.status : "open",
        urgent:
          typeof input.urgent === "boolean"
            ? input.urgent
            : (existingIssue?.urgent ?? report.urgentFlag),
        approvedReporters: nextReporters,
        distinctStudentCount: nextState.distinctStudentCount,
        bonusWinnerUid: nextState.bonusAward?.studentUid ?? null,
        bonusWinnerName: bonusWinnerEntry?.studentName ?? null,
        bonusAmount: nextState.bonusAward?.points ?? 0,
        issueTotalPoints: nextState.issueTotalPoints,
        validatedAt: existingIssue ? Timestamp.fromMillis(existingIssue.validatedAtMs) : serverTimestamp(),
        validatedAtMs: existingIssue ? existingIssue.validatedAtMs : nowMs,
        updatedAt: serverTimestamp(),
        updatedAtMs: nowMs,
      },
      { merge: true },
    );

    // 3. Upsert separate baseline point awards
    for (const award of Object.values(nextState.baselineAwards)) {
      const reporterName = nextReporters[award.studentUid]?.studentName ?? "Campus Contributor";
      tx.set(doc(db, "pointAwards", award.id), {
        ...award,
        studentName: reporterName,
        issueTitle,
        locationLabel: issueLocationLabel,
        updatedAt: serverTimestamp(),
        updatedAtMs: nowMs,
      });
    }

    // 4. Upsert single first-reporter bonus award (transfers automatically when winner changes)
    if (nextState.bonusAward) {
      const bonusName =
        nextReporters[nextState.bonusAward.studentUid]?.studentName ?? "Campus Contributor";
      tx.set(doc(db, "pointAwards", nextState.bonusAward.id), {
        ...nextState.bonusAward,
        studentName: bonusName,
        issueTitle,
        locationLabel: issueLocationLabel,
        updatedAt: serverTimestamp(),
        updatedAtMs: nowMs,
      });
    }

    // 5. Apply exact balance deltas to affected student profiles
    const leaderboardUpdates: Array<{
      uid: string;
      name: string;
      baselinePoints: number;
      bonusPoints: number;
      totalPoints: number;
    }> = [];

    for (const delta of deltas) {
      const existingUser = userSnaps.get(delta.studentUid);
      if (!existingUser) continue;

      const currentBaseline =
        typeof existingUser.baselinePoints === "number" ? existingUser.baselinePoints : 0;
      const currentBonus =
        typeof existingUser.bonusPoints === "number" ? existingUser.bonusPoints : 0;

      const nextBaseline = Math.max(0, currentBaseline + delta.baselineDelta);
      const nextBonus = Math.max(0, currentBonus + delta.bonusDelta);
      const nextTotal = nextBaseline + nextBonus;
      const displayName =
        typeof existingUser.name === "string" && existingUser.name.trim()
          ? existingUser.name.trim()
          : (nextReporters[delta.studentUid]?.studentName ?? "Campus Contributor");

      tx.update(doc(db, "users", delta.studentUid), {
        baselinePoints: nextBaseline,
        bonusPoints: nextBonus,
        totalPoints: nextTotal,
      });

      leaderboardUpdates.push({
        uid: delta.studentUid,
        name: displayName,
        baselinePoints: nextBaseline,
        bonusPoints: nextBonus,
        totalPoints: nextTotal,
      });
    }

    return {
      result: {
        alreadyApproved: false,
        issueId: issueRef.id,
        issueTitle,
        distinctStudentCount: nextState.distinctStudentCount,
        bonusWinnerName: bonusWinnerEntry?.studentName ?? null,
        bonusTransferredFrom,
        issueTotalPoints: nextState.issueTotalPoints,
      },
      leaderboardUpdates,
    };
  }).then(async (txOut): Promise<ApproveReportResult> => {
    if (txOut.leaderboardUpdates.length > 0) {
      const syncNow = Date.now();
      await Promise.all(
        txOut.leaderboardUpdates.map((entry) =>
          setDoc(
            doc(db, "leaderboard", entry.uid),
            {
              ...entry,
              updatedAt: serverTimestamp(),
              updatedAtMs: syncNow,
            },
            { merge: true },
          ).catch(() => {}),
        ),
      );
    }
    return txOut.result;
  });
}

/**
 * Rejects an invalid report:
 * - Awards 0 points
 * - Deletes the uploaded photo/video from Vercel Blob
 * - Deletes the report document from Firestore
 * - Records a brief "Not approved (0 pts)" notice for the student
 */
export async function rejectReportAndCleanup(input: {
  reportId: string;
  adminUid: string;
  reason?: string;
}): Promise<void> {
  const { auth, db } = requireServices();
  const reportRef = doc(db, "reports", input.reportId);
  const snap = await getDoc(reportRef);

  if (!snap.exists()) {
    return;
  }

  const report = parseReportDoc(snap.id, snap.data() as Record<string, unknown>);
  if (report.status === "approved") {
    throw new Error("Approved reports cannot be rejected. Use Revoke Points instead.");
  }

  // Delete uploaded media from Vercel Blob first
  if (report.mediaUrl && auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken();
    await deleteBlobMedia(report.mediaUrl, idToken);
  }

  const batch = writeBatch(db);
  batch.delete(reportRef);
  batch.set(doc(db, "studentNotices", report.id), {
    studentUid: report.studentUid,
    type: "rejected",
    locationLabel: report.locationLabel,
    observedAtIso: report.observedAtIso,
    submittedAtMs: report.submittedAtMs,
    rejectedAt: serverTimestamp(),
    rejectedAtMs: Date.now(),
    rejectedBy: input.adminUid,
    pointsAwarded: 0,
    reason:
      input.reason?.trim() ||
      "Marked invalid during review. No points were awarded.",
  });
  await batch.commit();
}

export interface RevokeReportResult {
  revokedStudentName: string;
  pointsRevoked: number;
  bonusTransferredTo: string | null;
  bonusRemoved: boolean;
  issueDeleted: boolean;
}

/**
 * Atomically revokes points from an approved report (AI or human) found invalid:
 * - Reconciles baseline & first-reporter bonus across all remaining reporters on the issue
 * - Transfers the bonus to the next earliest valid student if >= 2 remain, or removes it if < 2 remain
 * - Deletes the invalid report, removes empty issues, records a "Points revoked (0 pts)" notice,
 *   and deletes uploaded media from Vercel Blob.
 */
export async function revokeApprovedReportAndCleanup(input: {
  reportId: string;
  adminUid: string;
  reason?: string;
}): Promise<RevokeReportResult> {
  const { auth, db } = requireServices();
  const reportRef = doc(db, "reports", input.reportId);
  const initialSnap = await getDoc(reportRef);

  if (!initialSnap.exists()) {
    throw new Error("This report has already been removed.");
  }

  const initialReport = parseReportDoc(
    initialSnap.id,
    initialSnap.data() as Record<string, unknown>,
  );
  if (initialReport.status !== "approved" || !initialReport.issueId) {
    throw new Error("Only approved reports can have points revoked.");
  }

  // Check if the same student has another approved report on this same issue
  const siblingReportsSnap = await getDocs(
    query(collection(db, "reports"), where("issueId", "==", initialReport.issueId)),
  );
  const otherApprovedBySameStudent = siblingReportsSnap.docs
    .filter((d) => d.id !== input.reportId)
    .map((d) => parseReportDoc(d.id, d.data() as Record<string, unknown>))
    .filter((r) => r.status === "approved" && r.studentUid === initialReport.studentUid)
    .sort((a, b) => a.submittedAtMs - b.submittedAtMs);

  const fallbackSameStudentReport = otherApprovedBySameStudent[0] ?? null;

  const txResult = await runTransaction(db, async (tx) => {
    const repSnap = await tx.get(reportRef);
    if (!repSnap.exists()) {
      throw new Error("This report was already removed.");
    }
    const report = parseReportDoc(repSnap.id, repSnap.data() as Record<string, unknown>);
    if (report.status !== "approved" || !report.issueId) {
      throw new Error("Report is no longer approved.");
    }

    const issueRef = doc(db, "issues", report.issueId);
    const issueSnap = await tx.get(issueRef);
    const existingIssue = issueSnap.exists()
      ? parseIssueDoc(issueSnap.id, issueSnap.data() as Record<string, unknown>)
      : null;

    const prevReporters: Record<string, ApprovedReporterEntry> = existingIssue
      ? { ...existingIssue.approvedReporters }
      : {};

    const prevContributions: ApprovedReportContribution[] = Object.values(
      prevReporters,
    ).map((entry) => ({
      reportId: entry.reportId,
      studentUid: entry.studentUid,
      submittedAtMs: entry.submittedAtMs,
    }));

    const intensityLevel =
      existingIssue?.intensityLevel ?? report.intensityLevel ?? 1;

    const previousState =
      prevContributions.length > 0
        ? computeIssueRewardState(report.issueId, intensityLevel, prevContributions)
        : null;

    // Rebuild approvedReporters without the revoked report
    const nextReporters: Record<string, ApprovedReporterEntry> = { ...prevReporters };
    if (fallbackSameStudentReport) {
      nextReporters[report.studentUid] = {
        reportId: fallbackSameStudentReport.id,
        studentUid: fallbackSameStudentReport.studentUid,
        studentName: fallbackSameStudentReport.studentName,
        studentId: fallbackSameStudentReport.studentId,
        submittedAtMs: fallbackSameStudentReport.submittedAtMs,
      };
    } else {
      delete nextReporters[report.studentUid];
    }

    const nextContributions: ApprovedReportContribution[] = Object.values(
      nextReporters,
    ).map((entry) => ({
      reportId: entry.reportId,
      studentUid: entry.studentUid,
      submittedAtMs: entry.submittedAtMs,
    }));

    const nextState = computeIssueRewardState(
      report.issueId,
      intensityLevel,
      nextContributions,
    );
    const deltas = diffIssueRewardStates(previousState, nextState);

    // Pre-read all affected student user docs before any writes
    const userSnaps = new Map<string, Record<string, unknown>>();
    for (const delta of deltas) {
      const uSnap = await tx.get(doc(db, "users", delta.studentUid));
      if (uSnap.exists()) {
        userSnaps.set(delta.studentUid, uSnap.data() as Record<string, unknown>);
      }
    }

    // 1. Delete invalid report & write revoked notice
    tx.delete(reportRef);
    tx.set(doc(db, "studentNotices", report.id), {
      studentUid: report.studentUid,
      type: "revoked",
      locationLabel: report.locationLabel,
      observedAtIso: report.observedAtIso,
      submittedAtMs: report.submittedAtMs,
      rejectedAt: serverTimestamp(),
      rejectedAtMs: Date.now(),
      rejectedBy: input.adminUid,
      pointsAwarded: 0,
      reason:
        input.reason?.trim() ||
        "Points revoked after admin verification found this report invalid.",
    });

    // 2. Delete or update baseline award for the revoked student
    const revokedStudentBaselineRef = doc(
      db,
      "pointAwards",
      baselineAwardDocId(report.issueId, report.studentUid),
    );
    if (!nextState.baselineAwards[report.studentUid]) {
      tx.delete(revokedStudentBaselineRef);
    } else {
      tx.set(revokedStudentBaselineRef, {
        ...nextState.baselineAwards[report.studentUid],
        issueTitle: existingIssue?.title ?? report.issueTitle ?? report.locationLabel,
        locationLabel: existingIssue?.locationLabel ?? report.locationLabel,
        updatedAt: serverTimestamp(),
      });
    }

    // 3. Transfer or delete the single first-reporter bonus award
    const bonusRef = doc(db, "pointAwards", bonusAwardDocId(report.issueId));
    const nextBonusEntry = nextState.bonusAward
      ? nextReporters[nextState.bonusAward.studentUid]
      : null;

    if (nextState.bonusAward) {
      tx.set(bonusRef, {
        ...nextState.bonusAward,
        issueTitle: existingIssue?.title ?? report.issueTitle ?? report.locationLabel,
        locationLabel: existingIssue?.locationLabel ?? report.locationLabel,
        updatedAt: serverTimestamp(),
      });
    } else if (previousState?.bonusAward) {
      tx.delete(bonusRef);
    }

    // 4. Update or delete issue if 0 valid reporters remain
    const issueDeleted = nextState.distinctStudentCount === 0;
    if (existingIssue) {
      if (issueDeleted) {
        tx.delete(issueRef);
      } else {
        tx.update(issueRef, {
          approvedReporters: nextReporters,
          distinctStudentCount: nextState.distinctStudentCount,
          bonusWinnerUid: nextState.bonusAward?.studentUid ?? null,
          bonusWinnerName: nextBonusEntry?.studentName ?? null,
          bonusAmount: nextState.bonusAward?.points ?? 0,
          issueTotalPoints: nextState.issueTotalPoints,
          updatedAt: serverTimestamp(),
          updatedAtMs: Date.now(),
        });
      }
    }

    // 5. Apply exact balance deltas to all affected users
    const leaderboardUpdates: Array<{
      uid: string;
      name: string;
      baselinePoints: number;
      bonusPoints: number;
      totalPoints: number;
    }> = [];

    for (const delta of deltas) {
      const existingUser = userSnaps.get(delta.studentUid);
      if (!existingUser) continue;

      const currentBaseline =
        typeof existingUser.baselinePoints === "number" ? existingUser.baselinePoints : 0;
      const currentBonus =
        typeof existingUser.bonusPoints === "number" ? existingUser.bonusPoints : 0;

      const nextBaseline = Math.max(0, currentBaseline + delta.baselineDelta);
      const nextBonus = Math.max(0, currentBonus + delta.bonusDelta);
      const nextTotal = nextBaseline + nextBonus;
      const displayName =
        typeof existingUser.name === "string" && existingUser.name.trim()
          ? existingUser.name.trim()
          : "Campus Contributor";

      tx.update(doc(db, "users", delta.studentUid), {
        baselinePoints: nextBaseline,
        bonusPoints: nextBonus,
        totalPoints: nextTotal,
      });

      leaderboardUpdates.push({
        uid: delta.studentUid,
        name: displayName,
        baselinePoints: nextBaseline,
        bonusPoints: nextBonus,
        totalPoints: nextTotal,
      });
    }

    const revokedDelta = deltas.find((d) => d.studentUid === report.studentUid);
    const prevBonusUid = previousState?.bonusAward?.studentUid ?? null;
    const nextBonusUid = nextState.bonusAward?.studentUid ?? null;

    return {
      result: {
        revokedStudentName: report.studentName,
        pointsRevoked: Math.abs(revokedDelta?.totalDelta ?? 0),
        bonusTransferredTo:
          nextBonusUid && nextBonusUid !== prevBonusUid
            ? (nextBonusEntry?.studentName ?? nextBonusUid)
            : null,
        bonusRemoved: Boolean(prevBonusUid && !nextBonusUid),
        issueDeleted,
      },
      leaderboardUpdates,
    };
  });

  const syncNow = Date.now();
  await Promise.all(
    txResult.leaderboardUpdates.map((entry) =>
      setDoc(
        doc(db, "leaderboard", entry.uid),
        {
          ...entry,
          updatedAt: serverTimestamp(),
          updatedAtMs: syncNow,
        },
        { merge: true },
      ).catch(() => {}),
    ),
  );

  // Delete uploaded media from Vercel Blob after Firestore commit
  if (initialReport.mediaUrl && auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken();
    await deleteBlobMedia(initialReport.mediaUrl, idToken).catch(() => {});
  }

  return txResult.result;
}

export async function toggleReportUrgentFlag(
  reportId: string,
  urgentFlag: boolean,
): Promise<void> {
  const { db } = requireServices();
  await updateDoc(doc(db, "reports", reportId), { urgentFlag });
}

export async function toggleIssueUrgentFlag(
  issueId: string,
  urgent: boolean,
): Promise<void> {
  const { db } = requireServices();
  await updateDoc(doc(db, "issues", issueId), {
    urgent,
    updatedAt: serverTimestamp(),
    updatedAtMs: Date.now(),
  });
}

export async function setIssueStatus(
  issueId: string,
  status: IssueStatus,
): Promise<void> {
  const { db } = requireServices();
  await updateDoc(doc(db, "issues", issueId), {
    status,
    updatedAt: serverTimestamp(),
    updatedAtMs: Date.now(),
  });
}

export function subscribeAllAwards(
  onData: (awards: PointAwardDoc[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, "pointAwards"),
    (snap) => {
      const list = snap.docs
        .map((d) => parseAwardDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export function subscribeLeaderboardEntries(
  onData: (entries: LeaderboardEntry[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, "leaderboard"),
    (snap) => {
      const list: LeaderboardEntry[] = snap.docs.map((d) => {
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
          updatedAtMs: timestampToMs(data.updatedAt ?? data.updatedAtMs, 0),
        };
      });
      onData(list);
    },
    (err) => onError?.(err),
  );
}

function parseSemesterDoc(id: string, data: Record<string, unknown>): SemesterDoc {
  const rawWinners = Array.isArray(data.winners) ? data.winners : undefined;
  const winners: SemesterWinner[] | undefined = rawWinners
    ? rawWinners
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => ({
          uid: String(item.uid ?? item.id ?? ""),
          name: String(item.name ?? "Campus Contributor"),
          points: typeof item.points === "number" ? item.points : 0,
        }))
        .filter((w) => w.uid)
    : undefined;

  return {
    id,
    name: String(data.name ?? "Semester"),
    start: String(data.start ?? ""),
    end: String(data.end ?? ""),
    winners,
  };
}

export function subscribeSemesters(
  onData: (semesters: SemesterDoc[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, "semesters"),
    (snap) => {
      const list = snap.docs
        .map((d) => parseSemesterDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.start.localeCompare(b.start));
      onData(list);
    },
    (err) => onError?.(err),
  );
}

export async function createSemester(
  input: { name: string; start: string; end: string },
  existing: readonly SemesterDoc[],
): Promise<void> {
  const { db } = requireServices();
  const validationError = validateNewSemester(existing, input);
  if (validationError) {
    throw new Error(validationError);
  }

  await addDoc(collection(db, "semesters"), {
    name: input.name.trim(),
    start: input.start,
    end: input.end,
    createdAt: serverTimestamp(),
  });
}

export async function finalizeEndedSemesters(
  semesters: readonly SemesterDoc[],
  awards: readonly PointAwardDoc[],
  entries: readonly LeaderboardEntry[],
  nowMs = Date.now(),
): Promise<number> {
  const { db } = requireServices();
  const ended = findEndedUnarchivedSemesters(semesters, nowMs);
  if (ended.length === 0) return 0;

  const batch = writeBatch(db);
  for (const term of ended) {
    const winners = computeSemesterWinners(awards, entries, term);
    batch.update(doc(db, "semesters", term.id), {
      winners,
      archivedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return ended.length;
}
