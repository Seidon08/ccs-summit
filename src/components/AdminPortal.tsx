"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { formatDateTime, formatIsoDateTime, getEvidenceViewUrl } from "@/lib/format";
import {
  countPendingReportsAtLocation,
  countRecentIssuesAtLocation,
} from "@/lib/location";
import {
  approveReportTransaction,
  loginWithIdentifier,
  logoutCurrentUser,
  mapFirebaseError,
  rejectReportAndCleanup,
  revokeApprovedReportAndCleanup,
  setIssueStatus,
  subscribeAllIssues,
  subscribeAllReports,
  toggleIssueUrgentFlag,
  toggleReportUrgentFlag,
  triggerAiReview,
} from "@/lib/repository";
import {
  INTENSITY_RUBRIC,
  getIntensityDefinition,
  type IntensityLevel,
} from "@/lib/scoring";
import type { FacilityIssue, FacilityReport } from "@/lib/types";

type AdminTab = "queue" | "issues" | "reviewed";
type QueueSort = "priority" | "location_freq" | "oldest" | "newest";

interface ReviewDraft {
  mode: "new" | "existing";
  existingIssueId: string;
  newIssueTitle: string;
  intensityLevel: IntensityLevel;
  urgent: boolean;
  rejectReason: string;
}

export function AdminPortal() {
  const { firebaseReady, authUser, profile, loading, error: authContextError } = useAuth();

  // Admin login state
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Admin workspace state
  const [activeTab, setActiveTab] = useState<AdminTab>("queue");
  const [queueSort, setQueueSort] = useState<QueueSort>("priority");
  const [rawReports, setRawReports] = useState<FacilityReport[]>([]);
  const [rawIssues, setRawIssues] = useState<FacilityIssue[]>([]);
  const [referenceNowMs, setReferenceNowMs] = useState<number>(0);
  const [dataError, setDataError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, ReviewDraft>>({});
  const [reviewedFilter, setReviewedFilter] = useState<"all" | "ai">("all");
  const [revokeReasons, setRevokeReasons] = useState<Record<string, string>>({});

  const isAdmin = Boolean(authUser && profile?.role === "admin");

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    const unsubReports = subscribeAllReports(
      (next) => {
        setRawReports(next);
        setReferenceNowMs(Date.now());
        setDataError(null);
      },
      (err) => setDataError(mapFirebaseError(err)),
    );
    const unsubIssues = subscribeAllIssues(
      (next) => {
        setRawIssues(next);
        setReferenceNowMs(Date.now());
      },
      (err) => setDataError(mapFirebaseError(err)),
    );

    return () => {
      unsubReports();
      unsubIssues();
    };
  }, [isAdmin]);

  const reports = useMemo(() => (isAdmin ? rawReports : []), [isAdmin, rawReports]);
  const issues = useMemo(() => (isAdmin ? rawIssues : []), [isAdmin, rawIssues]);

  const openIssues = useMemo(
    () => issues.filter((issue) => issue.status === "open"),
    [issues],
  );

  const pendingReports = useMemo(() => {
    const pending = reports.filter((r) => r.status === "pending");

    return [...pending].sort((a, b) => {
      if (queueSort === "oldest") return a.submittedAtMs - b.submittedAtMs;
      if (queueSort === "newest") return b.submittedAtMs - a.submittedAtMs;

      const freqA = countRecentIssuesAtLocation(issues, a.locationKey, referenceNowMs);
      const freqB = countRecentIssuesAtLocation(issues, b.locationKey, referenceNowMs);

      if (queueSort === "location_freq") {
        if (freqB !== freqA) return freqB - freqA;
        return a.submittedAtMs - b.submittedAtMs;
      }

      // Default priority sort: Urgent first, then 30-day location frequency, then oldest
      if (a.urgentFlag !== b.urgentFlag) return a.urgentFlag ? -1 : 1;
      if (freqB !== freqA) return freqB - freqA;
      return a.submittedAtMs - b.submittedAtMs;
    });
  }, [reports, issues, queueSort, referenceNowMs]);

  const approvedReports = useMemo(
    () =>
      reports
        .filter((r) => r.status === "approved")
        .sort((a, b) => (b.reviewedAtMs ?? b.submittedAtMs) - (a.reviewedAtMs ?? a.submittedAtMs)),
    [reports],
  );

  const aiApprovedCount = useMemo(
    () => approvedReports.filter((r) => r.approvalSource === "ai").length,
    [approvedReports],
  );

  const visibleApprovedReports = useMemo(
    () =>
      reviewedFilter === "ai"
        ? approvedReports.filter((r) => r.approvalSource === "ai")
        : approvedReports,
    [approvedReports, reviewedFilter],
  );

  function getOrCreateDraft(report: FacilityReport): ReviewDraft {
    const existing = reviewDrafts[report.id];
    if (existing) return existing;

    const aiMatchedOpen = report.aiReview?.matchedIssueId
      ? openIssues.find((i) => i.id === report.aiReview?.matchedIssueId)
      : undefined;
    const matchingOpen =
      aiMatchedOpen ?? openIssues.find((i) => i.locationKey === report.locationKey);
    return {
      mode: matchingOpen ? "existing" : "new",
      existingIssueId: matchingOpen?.id ?? openIssues[0]?.id ?? "",
      newIssueTitle:
        report.aiReview?.suggestedIssueTitle ||
        `${report.roomArea} — ${report.description.slice(0, 48)}`,
      intensityLevel:
        matchingOpen?.intensityLevel ?? report.aiReview?.suggestedIntensityLevel ?? 2,
      urgent: report.urgentFlag,
      rejectReason: "",
    };
  }

  function updateDraft(report: FacilityReport, patch: Partial<ReviewDraft>) {
    setReviewDrafts((prev) => {
      const current = prev[report.id] ?? getOrCreateDraft(report);
      const next: ReviewDraft = { ...current, ...patch };
      if (patch.mode === "existing" && patch.existingIssueId) {
        const matched = openIssues.find((i) => i.id === patch.existingIssueId);
        if (matched) next.intensityLevel = matched.intensityLevel;
      } else if (patch.existingIssueId) {
        const matched = openIssues.find((i) => i.id === patch.existingIssueId);
        if (matched) next.intensityLevel = matched.intensityLevel;
      }
      return { ...prev, [report.id]: next };
    });
  }

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      await loginWithIdentifier(identifier, password);
      setPassword("");
    } catch (err) {
      setLoginError(mapFirebaseError(err));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleApprove(report: FacilityReport) {
    if (!authUser) return;
    const draft = getOrCreateDraft(report);

    if (draft.mode === "existing" && !draft.existingIssueId) {
      setDataError("Select an existing issue or switch to Create New Issue.");
      return;
    }

    setBusyReportId(report.id);
    setDataError(null);
    setActionFeedback(null);
    try {
      const result = await approveReportTransaction({
        reportId: report.id,
        adminUid: authUser.uid,
        mode: draft.mode,
        existingIssueId: draft.mode === "existing" ? draft.existingIssueId : undefined,
        newIssueTitle: draft.mode === "new" ? draft.newIssueTitle : undefined,
        intensityLevel: draft.intensityLevel,
        urgent: draft.urgent,
      });

      if (result.alreadyApproved) {
        setActionFeedback(
          `Already approved (${result.issueTitle}). Point balances verified unchanged.`,
        );
      } else if (result.bonusTransferredFrom && result.bonusWinnerName) {
        setActionFeedback(
          `Approved! Linked to "${result.issueTitle}" (${result.distinctStudentCount} students, ${result.issueTotalPoints} total issue pts). First-reporter bonus transferred from ${result.bonusTransferredFrom} to ${result.bonusWinnerName}.`,
        );
      } else if (result.bonusWinnerName) {
        setActionFeedback(
          `Approved! Linked to "${result.issueTitle}" (${result.distinctStudentCount} students, ${result.issueTotalPoints} total issue pts). First-reporter bonus awarded to ${result.bonusWinnerName}.`,
        );
      } else {
        setActionFeedback(
          `Approved! Created/updated "${result.issueTitle}" (${result.issueTotalPoints} total issue pts).`,
        );
      }
      setExpandedReportId(null);
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleRetryApprovedReport(report: FacilityReport) {
    if (!authUser || !report.issueId || !report.intensityLevel) return;
    setBusyReportId(report.id);
    setDataError(null);
    setActionFeedback(null);
    try {
      const result = await approveReportTransaction({
        reportId: report.id,
        adminUid: authUser.uid,
        mode: "existing",
        existingIssueId: report.issueId,
        intensityLevel: report.intensityLevel,
      });
      setActionFeedback(
        result.alreadyApproved
          ? `Retry check passed for ${report.studentName}'s report on "${result.issueTitle}": balances remained completely unchanged (${result.issueTotalPoints} issue pts).`
          : `Reconciled "${result.issueTitle}".`,
      );
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleReject(report: FacilityReport) {
    if (!authUser) return;
    const draft = getOrCreateDraft(report);
    setBusyReportId(report.id);
    setDataError(null);
    setActionFeedback(null);
    try {
      await rejectReportAndCleanup({
        reportId: report.id,
        adminUid: authUser.uid,
        reason: draft.rejectReason,
      });
      setActionFeedback(
        `Rejected ${report.studentName}'s report (0 pts). Report and uploaded media deleted; brief notice sent to student.`,
      );
      setExpandedReportId(null);
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleRevokeApprovedReport(report: FacilityReport) {
    if (!authUser) return;
    setBusyReportId(report.id);
    setDataError(null);
    setActionFeedback(null);
    try {
      const result = await revokeApprovedReportAndCleanup({
        reportId: report.id,
        adminUid: authUser.uid,
        reason: revokeReasons[report.id],
      });

      const extras: string[] = [];
      if (result.bonusTransferredTo) {
        extras.push(`first-reporter bonus transferred to ${result.bonusTransferredTo}`);
      } else if (result.bonusRemoved) {
        extras.push("first-reporter bonus removed (<2 distinct students left)");
      }
      if (result.issueDeleted) {
        extras.push("empty issue removed");
      }

      setActionFeedback(
        `Revoked ${result.pointsRevoked} pts from ${result.revokedStudentName} and deleted report + media.${
          extras.length > 0 ? ` (${extras.join("; ")})` : ""
        }`,
      );
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleRunAiCheck(report: FacilityReport) {
    setBusyReportId(report.id);
    setDataError(null);
    setActionFeedback(null);
    try {
      const res = await triggerAiReview(report.id);
      if (res.outcome === "auto_approved") {
        setActionFeedback(
          `AI auto-approved ${report.studentName}'s report ("${res.issueTitle ?? report.locationLabel}").`,
        );
      } else if (res.outcome === "needs_admin") {
        setActionFeedback(
          `AI flagged ${report.studentName}'s report for human review: ${res.reason ?? "Needs verification."}`,
        );
      } else {
        setActionFeedback(res.reason ?? "AI review skipped.");
      }
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleToggleReportUrgent(report: FacilityReport) {
    setBusyReportId(report.id);
    setDataError(null);
    try {
      await toggleReportUrgentFlag(report.id, !report.urgentFlag);
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleToggleIssueUrgent(issue: FacilityIssue) {
    setBusyIssueId(issue.id);
    setDataError(null);
    try {
      await toggleIssueUrgentFlag(issue.id, !issue.urgent);
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyIssueId(null);
    }
  }

  async function handleToggleIssueStatus(issue: FacilityIssue) {
    setBusyIssueId(issue.id);
    setDataError(null);
    try {
      await setIssueStatus(issue.id, issue.status === "open" ? "resolved" : "open");
    } catch (err) {
      setDataError(mapFirebaseError(err));
    } finally {
      setBusyIssueId(null);
    }
  }

  if (!firebaseReady) {
    return (
      <main className="app-shell">
        <header className="top-bar">
          <div className="brand-block">
            <span className="pixel-title brand-title">CCS-SUMMIT</span>
            <span className="brand-sub">Admin Review Console</span>
          </div>
          <Link href="/" className="nav-link">
            Student View
          </Link>
        </header>
        <section className="card notice-card">
          <h1 className="pixel-title section-title">Firebase Not Configured</h1>
          <p className="muted-copy">
            Save your <code>NEXT_PUBLIC_FIREBASE_*</code> variables in Vercel and redeploy.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell app-shell--wide">
      <header className="top-bar">
        <div className="brand-block">
          <span className="pixel-title brand-title">CCS-SUMMIT</span>
          <span className="brand-sub">Admin Review Queue</span>
        </div>

        <nav className="top-nav" aria-label="Admin navigation">
          <Link href="/" className="nav-link">
            Student View
          </Link>
          {authUser && (
            <button
              type="button"
              className="ghost-btn"
              onClick={() => logoutCurrentUser()}
            >
              Sign out
            </button>
          )}
        </nav>
      </header>

      {loading ? (
        <section className="card loading-card">
          <p className="muted-copy">Checking admin session...</p>
        </section>
      ) : !authUser ? (
        <section className="card admin-auth-card">
          <h1 className="pixel-title hero-heading">Admin Sign-In</h1>
          <p className="lead-copy">
            Sign in with an admin account whose Firestore <code>users/&#123;uid&#125;</code>{" "}
            document has <code>role: &quot;admin&quot;</code>.
          </p>

          {(loginError || authContextError) && (
            <div className="alert alert-error" role="alert">
              {loginError ?? authContextError}
            </div>
          )}

          <form className="form-stack" onSubmit={handleAdminLogin}>
            <label className="field">
              <span>Admin Email or ID</span>
              <input
                id="admin-login-id"
                type="text"
                required
                autoComplete="username"
                placeholder="e.g. admin@ccs-summit.edu"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Password</span>
              <input
                id="admin-login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            <button
              id="admin-login-submit"
              type="submit"
              className="btn-primary"
              disabled={loginBusy}
            >
              {loginBusy ? "Signing in..." : "Sign in to Admin Queue"}
            </button>
          </form>
        </section>
      ) : !isAdmin ? (
        <section className="card admin-auth-card">
          <h1 className="pixel-title section-title">Admin Role Required</h1>
          <p className="lead-copy">
            You are signed in as <strong>{profile?.name ?? authUser.email}</strong> (role:{" "}
            <code>{profile?.role ?? "missing profile"}</code>).
          </p>
          <p className="muted-copy">
            To grant this account admin access in Firebase Console:
          </p>
          <ol className="setup-steps">
            <li>
              Open <strong>Firestore Database</strong> in the <code>ccs-summit</code>{" "}
              project.
            </li>
            <li>
              Open or create document <code>users/{authUser.uid}</code>.
            </li>
            <li>
              Set field <code>role</code> (string) to <code>admin</code> (and{" "}
              <code>name</code> to your admin display name). This page updates automatically.
            </li>
          </ol>
          <div className="form-actions">
            <button
              type="button"
              className="ghost-btn"
              onClick={() => logoutCurrentUser()}
            >
              Sign out &amp; switch account
            </button>
            <Link href="/" className="btn-secondary">
              Back to Student View
            </Link>
          </div>
        </section>
      ) : (
        /* Authenticated Admin Console */
        <div className="admin-workspace">
          {/* Compact summary bar */}
          <section className="admin-summary-strip" aria-label="Queue summary">
            <div className="summary-tile">
              <span className="stat-label">Pending review</span>
              <strong className="summary-num">{pendingReports.length}</strong>
            </div>
            <div className="summary-tile">
              <span className="stat-label">Unresolved issues</span>
              <strong className="summary-num">{openIssues.length}</strong>
            </div>
            <div className="summary-tile">
              <span className="stat-label">Approved reports</span>
              <strong className="summary-num">{approvedReports.length}</strong>
            </div>
          </section>

          {actionFeedback && (
            <div className="alert alert-success" role="status">
              {actionFeedback}
            </div>
          )}
          {dataError && (
            <div className="alert alert-error" role="alert">
              {dataError}
            </div>
          )}

          {/* Navigation tabs + Sort controls */}
          <div className="admin-toolbar">
            <div className="tab-row" role="tablist" aria-label="Admin sections">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "queue"}
                className={`tab-btn ${activeTab === "queue" ? "is-active" : ""}`}
                onClick={() => setActiveTab("queue")}
              >
                Pending Queue ({pendingReports.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "issues"}
                className={`tab-btn ${activeTab === "issues" ? "is-active" : ""}`}
                onClick={() => setActiveTab("issues")}
              >
                Issues ({issues.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "reviewed"}
                className={`tab-btn ${activeTab === "reviewed" ? "is-active" : ""}`}
                onClick={() => setActiveTab("reviewed")}
              >
                Reviewed ({approvedReports.length})
              </button>
            </div>

            {activeTab === "queue" && (
              <label className="sort-control">
                <span>Sort:</span>
                <select
                  aria-label="Sort pending queue"
                  value={queueSort}
                  onChange={(e) => setQueueSort(e.target.value as QueueSort)}
                >
                  <option value="priority">Urgent &amp; Location Frequency</option>
                  <option value="location_freq">Recent Issues at Location (30d)</option>
                  <option value="oldest">Oldest Submission First</option>
                  <option value="newest">Newest Submission First</option>
                </select>
              </label>
            )}
          </div>

          {/* TAB 1: PENDING REVIEW QUEUE */}
          {activeTab === "queue" && (
            <section className="queue-list" aria-label="Pending reports queue">
              {pendingReports.length === 0 ? (
                <div className="card empty-card">
                  <h2 className="pixel-title sub-heading">Queue Clear</h2>
                  <p className="muted-copy">
                    No student reports are waiting for review right now.
                  </p>
                </div>
              ) : (
                pendingReports.map((report) => {
                  const recentLocationIssues = countRecentIssuesAtLocation(
                    issues,
                    report.locationKey,
                    referenceNowMs,
                  );
                  const pendingAtLocation = countPendingReportsAtLocation(
                    reports,
                    report.locationKey,
                  );
                  const matchingOpenIssues = openIssues.filter(
                    (i) => i.locationKey === report.locationKey,
                  );
                  const draft = getOrCreateDraft(report);
                  const selectedDef = getIntensityDefinition(draft.intensityLevel);
                  const isExpanded = expandedReportId === report.id;
                  const isBusy = busyReportId === report.id;

                  return (
                    <article
                      key={report.id}
                      className={`card queue-card ${report.urgentFlag ? "queue-card--urgent" : ""}`}
                    >
                      <div className="queue-card__main">
                        {/* Evidence Thumbnail */}
                        <div className="queue-card__media">
                          {report.mediaType === "video" ? (
                            <video
                              src={getEvidenceViewUrl(report.mediaUrl)}
                              controls
                              playsInline
                              className="queue-media-el"
                            />
                          ) : (
                            <a
                              href={getEvidenceViewUrl(report.mediaUrl)}
                              target="_blank"
                              rel="noreferrer"
                              title="Open full-resolution evidence"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={getEvidenceViewUrl(report.mediaUrl)}
                                alt={`Evidence for ${report.locationLabel}`}
                                className="queue-media-el"
                              />
                            </a>
                          )}
                        </div>

                        {/* Scannable Details */}
                        <div className="queue-card__body">
                          <div className="queue-card__header">
                            <div>
                              <h2 className="queue-location">{report.locationLabel}</h2>
                              <p className="queue-reporter">
                                {report.studentName} ({report.studentId})
                                {report.studentCourseProgram
                                  ? ` · ${report.studentCourseProgram}`
                                  : ""}
                                {report.studentYearLevel
                                  ? ` · ${report.studentYearLevel}`
                                  : ""}
                              </p>
                            </div>
                            <div className="queue-badges">
                              {report.urgentFlag && (
                                <span className="urgent-pill">Urgent Hazard</span>
                              )}
                              <button
                                type="button"
                                className="chip-btn"
                                disabled={isBusy}
                                onClick={() => handleToggleReportUrgent(report)}
                              >
                                {report.urgentFlag ? "Unmark urgent" : "Prioritize urgent"}
                              </button>
                            </div>
                          </div>

                          <p className="queue-description">{report.description}</p>

                          {report.aiReview && (
                            <div
                              className={`ai-banner ai-banner--${report.aiReview.verdict}`}
                            >
                              <strong>
                                AI Check (
                                {report.aiReview.verdict === "invalid"
                                  ? "Likely invalid"
                                  : report.aiReview.verdict === "valid"
                                    ? "Low-confidence valid"
                                    : "Uncertain"}
                                {" · "}
                                {Math.round(report.aiReview.confidence * 100)}%):
                              </strong>{" "}
                              {report.aiReview.reason}
                            </div>
                          )}

                          <div className="queue-timestamps">
                            <span>
                              <strong>Observed:</strong>{" "}
                              {formatIsoDateTime(report.observedAtIso)}
                            </span>
                            <span>
                              <strong>Submitted:</strong>{" "}
                              {formatDateTime(report.submittedAtMs)}
                            </span>
                          </div>

                          {/* Clearly labeled required priority counts */}
                          <div className="metric-strip">
                            <div className="metric-pill">
                              <span className="metric-label">
                                Recent issues at this location (30d):
                              </span>
                              <strong>{recentLocationIssues}</strong>
                            </div>
                            <div className="metric-pill">
                              <span className="metric-label">
                                Pending reports at this location:
                              </span>
                              <strong>{pendingAtLocation}</strong>
                            </div>
                            {matchingOpenIssues.length > 0 && (
                              <div className="metric-pill metric-pill--highlight">
                                <span className="metric-label">
                                  Students reporting matching open issue:
                                </span>
                                <strong>
                                  {matchingOpenIssues[0].distinctStudentCount} validated
                                </strong>
                              </div>
                            )}
                          </div>

                          <div className="queue-card__toggle-row">
                            <button
                              type="button"
                              className="btn-primary btn-compact"
                              onClick={() =>
                                setExpandedReportId(isExpanded ? null : report.id)
                              }
                            >
                              {isExpanded ? "Hide Review Panel" : "Review / Decide"}
                            </button>
                            {!report.aiReview && (
                              <button
                                type="button"
                                className="chip-btn"
                                disabled={isBusy}
                                onClick={() => handleRunAiCheck(report)}
                              >
                                {isBusy ? "Checking..." : "Run AI Check"}
                              </button>
                            )}
                            <a
                              href={getEvidenceViewUrl(report.mediaUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="ghost-btn"
                            >
                              Open Evidence
                            </a>
                          </div>
                        </div>
                      </div>

                      {/* Expandable Review Decision Drawer */}
                      {isExpanded && (
                        <div className="review-drawer">
                          <div className="review-section">
                            <h3 className="pixel-title drawer-heading">
                              1. Link or Create Issue
                            </h3>
                            <div className="radio-row">
                              <label className="radio-option">
                                <input
                                  type="radio"
                                  name={`mode-${report.id}`}
                                  checked={draft.mode === "new"}
                                  onChange={() =>
                                    updateDraft(report, { mode: "new" })
                                  }
                                />
                                <span>Create new issue</span>
                              </label>
                              <label className="radio-option">
                                <input
                                  type="radio"
                                  name={`mode-${report.id}`}
                                  checked={draft.mode === "existing"}
                                  disabled={openIssues.length === 0}
                                  onChange={() =>
                                    updateDraft(report, {
                                      mode: "existing",
                                      existingIssueId:
                                        draft.existingIssueId || openIssues[0]?.id || "",
                                    })
                                  }
                                />
                                <span>
                                  Link to existing unresolved issue ({openIssues.length})
                                </span>
                              </label>
                            </div>

                            {draft.mode === "new" ? (
                              <label className="field">
                                <span>Issue Title (underlying facility problem)</span>
                                <input
                                  type="text"
                                  value={draft.newIssueTitle}
                                  onChange={(e) =>
                                    updateDraft(report, {
                                      newIssueTitle: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. Broken sink in 2F East Restroom"
                                />
                              </label>
                            ) : (
                              <label className="field">
                                <span>Select Unresolved Issue</span>
                                <select
                                  value={draft.existingIssueId}
                                  onChange={(e) =>
                                    updateDraft(report, {
                                      existingIssueId: e.target.value,
                                    })
                                  }
                                >
                                  {openIssues
                                    .slice()
                                    .sort((a, b) => {
                                      const aMatch = a.locationKey === report.locationKey ? 0 : 1;
                                      const bMatch = b.locationKey === report.locationKey ? 0 : 1;
                                      return aMatch - bMatch;
                                    })
                                    .map((issue) => {
                                      const def = getIntensityDefinition(
                                        issue.intensityLevel,
                                      );
                                      const sameLoc =
                                        issue.locationKey === report.locationKey
                                          ? "[Same location] "
                                          : "";
                                      return (
                                        <option key={issue.id} value={issue.id}>
                                          {sameLoc}
                                          {issue.title} — {issue.locationLabel} (
                                          {issue.distinctStudentCount} validated ·{" "}
                                          {def.displayLabel})
                                        </option>
                                      );
                                    })}
                                </select>
                              </label>
                            )}
                          </div>

                          <div className="review-section">
                            <h3 className="pixel-title drawer-heading">
                              2. Assign Intensity (Fixed Points)
                            </h3>
                            <div className="intensity-grid">
                              {INTENSITY_RUBRIC.map((item) => (
                                <button
                                  key={item.level}
                                  type="button"
                                  className={`intensity-option ${
                                    draft.intensityLevel === item.level ? "is-selected" : ""
                                  }`}
                                  onClick={() =>
                                    updateDraft(report, { intensityLevel: item.level })
                                  }
                                >
                                  <span className="intensity-option__top">
                                    <strong>
                                      L{item.level} · {item.severity}
                                    </strong>
                                    <span className="intensity-pts">
                                      {item.baselinePoints} pts
                                    </span>
                                  </span>
                                  <span className="intensity-theme">{item.themeName}</span>
                                  <span className="intensity-bonus">
                                    +{item.firstReporterBonus} first-reporter bonus
                                  </span>
                                </button>
                              ))}
                            </div>
                            <p className="field-hint">
                              <strong>{selectedDef.displayLabel}:</strong>{" "}
                              {selectedDef.guidance}
                            </p>

                            <label className="checkbox-option">
                              <input
                                type="checkbox"
                                checked={draft.urgent}
                                onChange={(e) =>
                                  updateDraft(report, { urgent: e.target.checked })
                                }
                              />
                              <span>Flag this issue as an urgent hazard</span>
                            </label>
                          </div>

                          <div className="review-actions">
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={isBusy}
                              onClick={() => handleApprove(report)}
                            >
                              {isBusy
                                ? "Approving..."
                                : `Approve Report (+${selectedDef.baselinePoints} baseline pts)`}
                            </button>

                            <div className="reject-box">
                              <input
                                type="text"
                                placeholder="Optional rejection note for student"
                                value={draft.rejectReason}
                                onChange={(e) =>
                                  updateDraft(report, {
                                    rejectReason: e.target.value,
                                  })
                                }
                                disabled={isBusy}
                              />
                              <button
                                type="button"
                                className="btn-danger"
                                disabled={isBusy}
                                onClick={() => handleReject(report)}
                              >
                                {isBusy ? "Deleting..." : "Reject & Delete (0 pts)"}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </section>
          )}

          {/* TAB 2: VALIDATED ISSUES */}
          {activeTab === "issues" && (
            <section className="queue-list" aria-label="Validated campus issues">
              {issues.length === 0 ? (
                <div className="card empty-card">
                  <h2 className="pixel-title sub-heading">No Validated Issues Yet</h2>
                  <p className="muted-copy">
                    Approve a pending student report to create your first tracked facility
                    issue.
                  </p>
                </div>
              ) : (
                issues.map((issue) => {
                  const def = getIntensityDefinition(issue.intensityLevel);
                  const pendingAtLoc = countPendingReportsAtLocation(
                    reports,
                    issue.locationKey,
                  );
                  const recentAtLoc = countRecentIssuesAtLocation(
                    issues,
                    issue.locationKey,
                    referenceNowMs,
                  );
                  const isBusy = busyIssueId === issue.id;

                  return (
                    <article
                      key={issue.id}
                      className={`card issue-card ${issue.urgent ? "queue-card--urgent" : ""}`}
                    >
                      <div className="queue-card__header">
                        <div>
                          <div className="issue-title-row">
                            <h2 className="queue-location">{issue.title}</h2>
                            <span className={`status-pill status-pill--${issue.status}`}>
                              {issue.status === "open" ? "Unresolved" : "Resolved"}
                            </span>
                            {issue.urgent && (
                              <span className="urgent-pill">Urgent Hazard</span>
                            )}
                          </div>
                          <p className="queue-reporter">
                            {issue.locationLabel} · Validated{" "}
                            {formatDateTime(issue.validatedAtMs)}
                          </p>
                        </div>
                        <span className="intensity-badge">{def.displayLabel}</span>
                      </div>

                      <div className="metric-strip">
                        <div className="metric-pill metric-pill--highlight">
                          <span className="metric-label">
                            Students reporting this issue:
                          </span>
                          <strong>{issue.distinctStudentCount} validated</strong>
                        </div>
                        <div className="metric-pill">
                          <span className="metric-label">Pending at this location:</span>
                          <strong>{pendingAtLoc} pending</strong>
                        </div>
                        <div className="metric-pill">
                          <span className="metric-label">
                            Recent issues at this location (30d):
                          </span>
                          <strong>{recentAtLoc}</strong>
                        </div>
                      </div>

                      <div className="issue-reward-summary">
                        <span>
                          <strong>Issue points awarded:</strong> {issue.issueTotalPoints} pts
                          ({def.baselinePoints} baseline each
                          {issue.bonusWinnerName
                            ? ` · +${issue.bonusAmount} first-reporter bonus to ${issue.bonusWinnerName}`
                            : " · first-reporter bonus unlocks at 2 distinct students"}
                          )
                        </span>
                      </div>

                      <div className="issue-actions">
                        <button
                          type="button"
                          className="chip-btn"
                          disabled={isBusy}
                          onClick={() => handleToggleIssueUrgent(issue)}
                        >
                          {issue.urgent ? "Clear Urgent" : "Mark Urgent"}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn"
                          disabled={isBusy}
                          onClick={() => handleToggleIssueStatus(issue)}
                        >
                          {issue.status === "open" ? "Mark Resolved" : "Reopen Issue"}
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          )}

          {/* TAB 3: REVIEWED / APPROVED REPORTS (AI audit, revoke points, idempotent retry check) */}
          {activeTab === "reviewed" && (
            <section className="queue-list" aria-label="Reviewed reports">
              <div className="admin-toolbar">
                <div className="tab-row" role="group" aria-label="Filter reviewed reports">
                  <button
                    type="button"
                    className={`tab-btn ${reviewedFilter === "all" ? "is-active" : ""}`}
                    onClick={() => setReviewedFilter("all")}
                  >
                    All Reviewed ({approvedReports.length})
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${reviewedFilter === "ai" ? "is-active" : ""}`}
                    onClick={() => setReviewedFilter("ai")}
                  >
                    AI Auto-Approved ({aiApprovedCount})
                  </button>
                </div>
              </div>

              {visibleApprovedReports.length === 0 ? (
                <div className="card empty-card">
                  <h2 className="pixel-title sub-heading">No Reviewed Reports</h2>
                  <p className="muted-copy">
                    {reviewedFilter === "ai"
                      ? "No AI auto-approved reports yet."
                      : "Approved reports appear here for auditing, point revocation, and idempotent retry checks."}
                  </p>
                </div>
              ) : (
                visibleApprovedReports.map((report) => {
                  const def = report.intensityLevel
                    ? getIntensityDefinition(report.intensityLevel)
                    : null;
                  const isBusy = busyReportId === report.id;

                  return (
                    <article key={report.id} className="card reviewed-card">
                      <div className="queue-card__main">
                        <div className="queue-card__media">
                          {report.mediaType === "video" ? (
                            <video
                              src={getEvidenceViewUrl(report.mediaUrl)}
                              controls
                              playsInline
                              className="queue-media-el"
                            />
                          ) : (
                            <a
                              href={getEvidenceViewUrl(report.mediaUrl)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={getEvidenceViewUrl(report.mediaUrl)}
                                alt={`Evidence for ${report.locationLabel}`}
                                className="queue-media-el"
                              />
                            </a>
                          )}
                        </div>

                        <div className="queue-card__body">
                          <div className="queue-card__header">
                            <div>
                              <h2 className="queue-location">
                                {report.issueTitle ?? report.locationLabel}
                              </h2>
                              <p className="queue-reporter">
                                {report.studentName} ({report.studentId}) ·{" "}
                                {report.locationLabel}
                              </p>
                            </div>
                            <div className="pill-group">
                              {report.approvalSource === "ai" ? (
                                <span className="ai-badge">
                                  AI Auto-Approved
                                  {report.aiReview
                                    ? ` (${Math.round(report.aiReview.confidence * 100)}%)`
                                    : ""}
                                </span>
                              ) : (
                                <span className="status-pill status-pill--approved">
                                  Admin Approved
                                </span>
                              )}
                              {def && (
                                <span className="intensity-badge">{def.displayLabel}</span>
                              )}
                            </div>
                          </div>

                          <p className="queue-description">{report.description}</p>

                          {report.aiReview?.reason && (
                            <div className="ai-banner ai-banner--valid">
                              <strong>AI note:</strong> {report.aiReview.reason}
                            </div>
                          )}

                          <div className="queue-timestamps">
                            <span>Observed: {formatIsoDateTime(report.observedAtIso)}</span>
                            <span>Submitted: {formatDateTime(report.submittedAtMs)}</span>
                            <span>Reviewed: {formatDateTime(report.reviewedAtMs)}</span>
                          </div>

                          <div className="issue-actions">
                            <button
                              type="button"
                              className="chip-btn"
                              disabled={isBusy}
                              onClick={() => handleRetryApprovedReport(report)}
                            >
                              {isBusy
                                ? "Verifying..."
                                : "Retry Approval (Verify Balances Unchanged)"}
                            </button>
                            <a
                              href={getEvidenceViewUrl(report.mediaUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="ghost-btn"
                            >
                              View Evidence
                            </a>
                          </div>

                          <div className="reject-box revoke-box">
                            <input
                              type="text"
                              placeholder="Reason for revoking points (optional)"
                              value={revokeReasons[report.id] ?? ""}
                              onChange={(e) =>
                                setRevokeReasons((prev) => ({
                                  ...prev,
                                  [report.id]: e.target.value,
                                }))
                              }
                              disabled={isBusy}
                            />
                            <button
                              type="button"
                              className="btn-danger"
                              disabled={isBusy}
                              onClick={() => handleRevokeApprovedReport(report)}
                            >
                              {isBusy ? "Revoking..." : "Revoke Points & Delete"}
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          )}
        </div>
      )}
    </main>
  );
}
