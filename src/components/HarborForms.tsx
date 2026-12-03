"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatFileSize,
  getCurrentLocalDateTimeInput,
} from "@/lib/format";
import {
  countPendingReportsAtLocation,
  countRecentIssuesAtLocation,
} from "@/lib/location";
import {
  approveReportTransaction,
  loginWithIdentifier,
  mapFirebaseError,
  rejectReportAndCleanup,
  revokeApprovedReportAndCleanup,
  signUpStudent,
  submitFacilityReport,
  triggerAiReview,
  type AiReviewCallResult,
} from "@/lib/repository";
import {
  INTENSITY_RUBRIC,
  getIntensityDefinition,
  type IntensityLevel,
} from "@/lib/scoring";
import type {
  FacilityIssue,
  FacilityReport,
  ReportDraft,
  UserProfile,
} from "@/lib/types";
import { LocalFileEvidence } from "./HarborUI";

function draftStorageKey(uid: string): string {
  return `ccs_summit_harbor_draft_v2_${uid}`;
}

export function ReportForm({
  student,
  knownIssues,
  onSubmitted,
  onAiReviewDone,
}: {
  student: UserProfile;
  knownIssues: FacilityIssue[];
  onSubmitted: (reportId: string) => void;
  onAiReviewDone?: (result: AiReviewCallResult) => void;
}) {
  const initialDraft = useMemo<ReportDraft>(() => {
    if (typeof window === "undefined") {
      return {
        title: "",
        building: "",
        roomArea: "",
        observedAtLocal: "",
        description: "",
      };
    }
    try {
      const raw = window.localStorage.getItem(draftStorageKey(student.uid));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ReportDraft>;
        return {
          title: parsed.title ?? "",
          building: parsed.building ?? "",
          roomArea: parsed.roomArea ?? "",
          observedAtLocal:
            parsed.observedAtLocal || getCurrentLocalDateTimeInput(),
          description: parsed.description ?? "",
        };
      }
    } catch {
      // Ignore storage read errors
    }
    return {
      title: "",
      building: "",
      roomArea: "",
      observedAtLocal: getCurrentLocalDateTimeInput(),
      description: "",
    };
  }, [student.uid]);

  const [title, setTitle] = useState(initialDraft.title);
  const [building, setBuilding] = useState(initialDraft.building);
  const [roomArea, setRoomArea] = useState(initialDraft.roomArea);
  const [observedAtLocal, setObservedAtLocal] = useState(
    initialDraft.observedAtLocal,
  );
  const [description, setDescription] = useState(initialDraft.description);
  const [file, setFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-save draft so failed uploads never lose student input
  useEffect(() => {
    try {
      const hasAny = Boolean(
        title.trim() || building.trim() || roomArea.trim() || description.trim(),
      );
      if (!hasAny) {
        window.localStorage.removeItem(draftStorageKey(student.uid));
        return;
      }
      const next: ReportDraft = {
        title,
        building,
        roomArea,
        observedAtLocal,
        description,
      };
      window.localStorage.setItem(draftStorageKey(student.uid), JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }, [student.uid, title, building, roomArea, observedAtLocal, description]);

  const buildingSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const issue of knownIssues) {
      if (issue.building.trim()) set.add(issue.building.trim());
    }
    return Array.from(set).sort();
  }, [knownIssues]);

  const roomSuggestions = useMemo(() => {
    const set = new Set<string>();
    const bLower = building.trim().toLowerCase();
    for (const issue of knownIssues) {
      if (!bLower || issue.building.trim().toLowerCase() === bLower) {
        if (issue.roomArea.trim()) set.add(issue.roomArea.trim());
      }
    }
    return Array.from(set).sort();
  }, [knownIssues, building]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");

    if (!file) {
      setError("Please attach a photo or video before sending.");
      return;
    }

    setBusy(true);
    setUploadProgress(0);
    try {
      const { reportId } = await submitFacilityReport({
        student,
        title,
        building,
        roomArea,
        description,
        observedAtIso: new Date(observedAtLocal).toISOString(),
        file,
        onUploadProgress: setUploadProgress,
      });

      // Clear draft ONLY after confirmed save
      try {
        window.localStorage.removeItem(draftStorageKey(student.uid));
      } catch {
        // Ignore storage error
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      onSubmitted(reportId);

      // Fire-and-forget Gemini AI auto-review so valid reports earn points immediately
      triggerAiReview(reportId)
        .then((res) => onAiReviewDone?.(res))
        .catch(() => {});
    } catch (err) {
      setError(
        `${mapFirebaseError(err)} Your draft and selected file were kept so you can retry.`,
      );
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <label>
        Problem title
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Leaking faucet"
          required
          maxLength={100}
          disabled={busy}
        />
      </label>

      <div className="form-pair">
        <label>
          Building
          <input
            value={building}
            onChange={(e) => setBuilding(e.target.value)}
            placeholder="e.g. CCS Building"
            required
            list="harbor-buildings"
            disabled={busy}
          />
          <datalist id="harbor-buildings">
            {buildingSuggestions.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </label>

        <label>
          Room / Area
          <input
            value={roomArea}
            onChange={(e) => setRoomArea(e.target.value)}
            placeholder="e.g. 2F Restroom"
            required
            list="harbor-rooms"
            disabled={busy}
          />
          <datalist id="harbor-rooms">
            {roomSuggestions.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
      </div>

      <label>
        When observed
        <input
          type="datetime-local"
          value={observedAtLocal}
          onChange={(e) => setObservedAtLocal(e.target.value)}
          required
          disabled={busy}
        />
        <small>
          Stored separately from submission time. First-reporter bonus uses the
          system-recorded submission time.
        </small>
      </label>

      <label>
        Description
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          required
          placeholder="What happened, and who is affected?"
          disabled={busy}
        />
      </label>

      <label>
        Photo or video evidence
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          required={!file}
          disabled={busy}
          onChange={(e) => {
            setError("");
            setFile(e.target.files?.[0] ?? null);
          }}
        />
      </label>

      {file && (
        <div>
          <LocalFileEvidence file={file} />
          <small>
            {file.name} ({formatFileSize(file.size)})
          </small>
        </div>
      )}

      {uploadProgress !== null && (
        <div className="upload-progress" aria-live="polite">
          <div
            className="upload-progress__bar"
            style={{ width: `${uploadProgress}%` }}
          />
          <span>Uploading evidence {uploadProgress}%</span>
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      <button className="primary" type="submit" disabled={busy}>
        {busy ? "Sending…" : "Send report"}
      </button>
    </form>
  );
}

export function AccountForm({
  signup,
  adminHint = false,
  done,
  switchMode,
}: {
  signup: boolean;
  adminHint?: boolean;
  done: () => void;
  switchMode: () => void;
}) {
  const [name, setName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [courseProgram, setCourseProgram] = useState("");
  const [yearLevel, setYearLevel] = useState("1");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (signup) {
        await signUpStudent({
          name,
          studentId,
          courseProgram,
          yearLevel,
          password,
        });
      } else {
        await loginWithIdentifier(studentId, password);
      }
      done();
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <p className="muted">
        {signup
          ? "Create your CCS-SUMMIT student account. Your Student ID is accepted as entered."
          : adminHint
            ? "Sign in with your Admin email or Student ID."
            : "Log in with your Student ID and password (admins can enter their admin email)."}
      </p>

      {signup && (
        <label>
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
            placeholder="e.g. Ana Reyes"
            disabled={busy}
          />
        </label>
      )}

      <label>
        {signup ? "Student ID" : "Student ID or Admin Email"}
        <input
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          required
          autoComplete="username"
          placeholder={signup ? "e.g. 2024-00142" : "e.g. 2024-00142 or admin@ccs-summit.edu"}
          disabled={busy}
        />
      </label>

      {signup && (
        <div className="form-pair">
          <label>
            Course / program
            <input
              value={courseProgram}
              onChange={(e) => setCourseProgram(e.target.value)}
              required
              placeholder="e.g. BS Computer Science"
              disabled={busy}
            />
          </label>
          <label>
            Year level
            <select
              value={yearLevel}
              onChange={(e) => setYearLevel(e.target.value)}
              disabled={busy}
            >
              {["1", "2", "3", "4", "5", "6"].map((n) => (
                <option key={n} value={n}>
                  Year {n}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
          autoComplete={signup ? "new-password" : "current-password"}
          placeholder={signup ? "At least 6 characters" : "Enter your password"}
          disabled={busy}
        />
      </label>

      {error && <p role="alert">{error}</p>}

      <button disabled={busy} className="primary" type="submit">
        {busy ? "Please wait…" : signup ? "Create account" : "Log in"}
      </button>

      <button type="button" className="text-button" onClick={switchMode}>
        {signup
          ? "Already registered? Log in"
          : "New student? Create an account"}
      </button>
    </form>
  );
}

export function AdminReviewForm({
  report,
  allReports,
  issues,
  adminUid,
  nowMs,
  onDone,
}: {
  report: FacilityReport;
  allReports: FacilityReport[];
  issues: FacilityIssue[];
  adminUid: string;
  nowMs: number;
  onDone: (feedback: string) => void;
}) {
  const openIssues = useMemo(
    () => issues.filter((i) => i.status === "open"),
    [issues],
  );

  const defaultMatchedIssue = useMemo(() => {
    if (report.aiReview?.matchedIssueId) {
      const aiMatch = openIssues.find(
        (i) => i.id === report.aiReview?.matchedIssueId,
      );
      if (aiMatch) return aiMatch;
    }
    return openIssues.find((i) => i.locationKey === report.locationKey);
  }, [openIssues, report.aiReview?.matchedIssueId, report.locationKey]);

  const [matchIssueId, setMatchIssueId] = useState(
    defaultMatchedIssue?.id ?? "",
  );
  const [newIssueTitle, setNewIssueTitle] = useState(
    report.aiReview?.suggestedIssueTitle || report.title,
  );
  const [intensityLevel, setIntensityLevel] = useState<IntensityLevel>(
    defaultMatchedIssue?.intensityLevel ??
      report.aiReview?.suggestedIntensityLevel ??
      2,
  );
  const [urgent, setUrgent] = useState(report.urgentFlag);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedIssue = openIssues.find((i) => i.id === matchIssueId) ?? null;
  const effectiveLevel: IntensityLevel = selectedIssue
    ? selectedIssue.intensityLevel
    : intensityLevel;
  const levelDef = getIntensityDefinition(effectiveLevel);

  const recentIssuesCount = countRecentIssuesAtLocation(
    issues,
    report.locationKey,
    nowMs,
  );
  const pendingAtLocation = countPendingReportsAtLocation(
    allReports,
    report.locationKey,
  );

  async function handleApprove() {
    setBusy(true);
    setError("");
    try {
      const result = await approveReportTransaction({
        reportId: report.id,
        adminUid,
        mode: selectedIssue ? "existing" : "new",
        existingIssueId: selectedIssue?.id,
        newIssueTitle: selectedIssue ? undefined : newIssueTitle,
        intensityLevel: effectiveLevel,
        urgent,
      });

      if (result.alreadyApproved) {
        onDone(
          `Already approved (${result.issueTitle}). Point balances verified unchanged.`,
        );
      } else if (result.bonusTransferredFrom && result.bonusWinnerName) {
        onDone(
          `Approved "${result.issueTitle}" (${result.issueTotalPoints} issue pts). First-reporter bonus transferred from ${result.bonusTransferredFrom} to ${result.bonusWinnerName}.`,
        );
      } else if (result.bonusWinnerName) {
        onDone(
          `Approved "${result.issueTitle}" (${result.issueTotalPoints} issue pts). First-reporter bonus awarded to ${result.bonusWinnerName}.`,
        );
      } else {
        onDone(
          `Approved "${result.issueTitle}" (+${levelDef.baselinePoints} baseline pts).`,
        );
      }
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    setBusy(true);
    setError("");
    try {
      await rejectReportAndCleanup({
        reportId: report.id,
        adminUid,
        reason: rejectReason,
      });
      onDone(
        `Rejected ${report.studentName}'s report (0 pts). Report and uploaded media deleted.`,
      );
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAi() {
    setBusy(true);
    setError("");
    try {
      const res = await triggerAiReview(report.id);
      if (res.outcome === "auto_approved") {
        onDone(
          `AI auto-approved "${res.issueTitle ?? report.title}" and awarded points.`,
        );
      } else {
        setError(res.reason || "AI flagged this report for manual admin review.");
      }
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="review-form">
      {report.aiReview && (
        <div className={`ai-note ai-note--${report.aiReview.verdict}`}>
          <strong>
            AI Check ({report.aiReview.verdict} ·{" "}
            {Math.round(report.aiReview.confidence * 100)}%):
          </strong>{" "}
          {report.aiReview.reason}
        </div>
      )}

      <div className="metric-notes">
        <small>
          <strong>Recent issues at this location (past 30 days):</strong>{" "}
          {recentIssuesCount}
        </small>
        <small>
          <strong>Pending reports at this location:</strong> {pendingAtLocation}
        </small>
        {selectedIssue && (
          <small>
            <strong>Students reporting this issue:</strong>{" "}
            {selectedIssue.distinctStudentCount} validated distinct student
            {selectedIssue.distinctStudentCount === 1 ? "" : "s"}
          </small>
        )}
      </div>

      <label>
        Link to unresolved issue
        <select
          value={matchIssueId}
          onChange={(e) => {
            const nextId = e.target.value;
            setMatchIssueId(nextId);
            const matched = openIssues.find((i) => i.id === nextId);
            if (matched) setIntensityLevel(matched.intensityLevel);
          }}
          disabled={busy}
        >
          <option value="">Create new issue</option>
          {openIssues
            .slice()
            .sort((a, b) => {
              const aSame = a.locationKey === report.locationKey ? 0 : 1;
              const bSame = b.locationKey === report.locationKey ? 0 : 1;
              return aSame - bSame;
            })
            .map((issue) => {
              const def = getIntensityDefinition(issue.intensityLevel);
              const prefix =
                issue.locationKey === report.locationKey ? "[Same location] " : "";
              return (
                <option key={issue.id} value={issue.id}>
                  {prefix}
                  {issue.title} · {issue.locationLabel} ({issue.distinctStudentCount}{" "}
                  validated · {def.themeName})
                </option>
              );
            })}
        </select>
      </label>

      {!selectedIssue && (
        <label>
          New issue title
          <input
            value={newIssueTitle}
            onChange={(e) => setNewIssueTitle(e.target.value)}
            placeholder="e.g. Broken sink in 2F Restroom"
            disabled={busy}
          />
        </label>
      )}

      <label>
        Intensity level (fixed points)
        <select
          value={effectiveLevel}
          disabled={busy || Boolean(selectedIssue)}
          onChange={(e) =>
            setIntensityLevel(Number(e.target.value) as IntensityLevel)
          }
        >
          {INTENSITY_RUBRIC.map((item) => (
            <option key={item.level} value={item.level}>
              L{item.level} · {item.severity} — {item.themeName} (
              {item.baselinePoints} pts, +{item.firstReporterBonus} bonus)
            </option>
          ))}
        </select>
        <small>{levelDef.guidance}</small>
      </label>

      <label className="inline-check">
        <input
          type="checkbox"
          checked={urgent}
          onChange={(e) => setUrgent(e.target.checked)}
          disabled={busy}
        />
        <span>Prioritize as urgent hazard</span>
      </label>

      {error && <p role="alert">{error}</p>}

      {rejectMode ? (
        <div className="reject-confirm">
          <p>
            Delete this report and its uploaded evidence for zero points? The
            student will see a brief &quot;Not approved (0 pts)&quot; notice.
          </p>
          <input
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Optional note for student"
            disabled={busy}
          />
          <div className="actions">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={handleReject}
            >
              {busy ? "Deleting…" : "Confirm reject & delete"}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setRejectMode(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={handleApprove}
          >
            {busy ? "Approving…" : `Approve (+${levelDef.baselinePoints} pts)`}
          </button>
          {(!report.aiReview || report.aiReview.confidence === 0) && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={handleRunAi}
            >
              {report.aiReview ? "Retry AI check" : "Run AI check"}
            </button>
          )}
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => setRejectMode(true)}
          >
            Reject report
          </button>
        </div>
      )}
    </div>
  );
}

export function AdminApprovedActions({
  report,
  adminUid,
  onDone,
}: {
  report: FacilityReport;
  adminUid: string;
  onDone: (feedback: string) => void;
}) {
  const [revokeMode, setRevokeMode] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleRetryApproval() {
    if (!report.issueId || !report.intensityLevel) return;
    setBusy(true);
    setError("");
    try {
      const res = await approveReportTransaction({
        reportId: report.id,
        adminUid,
        mode: "existing",
        existingIssueId: report.issueId,
        intensityLevel: report.intensityLevel,
      });
      onDone(
        res.alreadyApproved
          ? `Retry verified for "${res.issueTitle}": balances stayed completely unchanged (${res.issueTotalPoints} issue pts).`
          : `Reconciled "${res.issueTitle}".`,
      );
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke() {
    setBusy(true);
    setError("");
    try {
      const res = await revokeApprovedReportAndCleanup({
        reportId: report.id,
        adminUid,
        reason,
      });
      const details: string[] = [];
      if (res.bonusTransferredTo) {
        details.push(`bonus transferred to ${res.bonusTransferredTo}`);
      } else if (res.bonusRemoved) {
        details.push("first-reporter bonus removed (<2 students left)");
      }
      if (res.issueDeleted) {
        details.push("empty issue removed");
      }
      onDone(
        `Revoked ${res.pointsRevoked} pts from ${res.revokedStudentName} and deleted report + media.${
          details.length ? ` (${details.join("; ")})` : ""
        }`,
      );
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="review-form">
      {report.aiReview?.reason && (
        <div className="ai-note ai-note--valid">
          <strong>
            {report.approvalSource === "ai" ? "AI Auto-Approved" : "AI Note"} (
            {Math.round(report.aiReview.confidence * 100)}%):
          </strong>{" "}
          {report.aiReview.reason}
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      {revokeMode ? (
        <div className="reject-confirm">
          <p>
            Revoke awarded points from <strong>{report.studentName}</strong>,
            reconcile any first-reporter bonus, and delete this report +
            evidence?
          </p>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for revoking points (optional)"
            disabled={busy}
          />
          <div className="actions">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={handleRevoke}
            >
              {busy ? "Revoking…" : "Confirm revoke points & delete"}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setRevokeMode(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={handleRetryApproval}
          >
            {busy ? "Verifying…" : "Retry approval (check idempotency)"}
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => setRevokeMode(true)}
          >
            Revoke points &amp; delete
          </button>
        </div>
      )}
    </div>
  );
}
