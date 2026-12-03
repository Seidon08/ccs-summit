"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { NightCampusScene, type CampusSceneState } from "./NightCampusScene";
import {
  formatDateTime,
  formatFileSize,
  formatIsoDateTime,
  getCurrentLocalDateTimeInput,
} from "@/lib/format";
import {
  dismissStudentNotice,
  loginWithIdentifier,
  logoutCurrentUser,
  mapFirebaseError,
  signUpStudent,
  submitFacilityReport,
  subscribeAllIssues,
  subscribeStudentAwards,
  subscribeStudentNotices,
  subscribeStudentReports,
  triggerAiReview,
} from "@/lib/repository";
import { getIntensityDefinition } from "@/lib/scoring";
import type {
  FacilityIssue,
  FacilityReport,
  PointAwardDoc,
  ReportDraft,
  StudentNotice,
} from "@/lib/types";

function draftStorageKey(uid: string): string {
  return `ccs_summit_report_draft_v1_${uid}`;
}

export function StudentPortal() {
  const { firebaseReady, authUser, profile, loading, error: authContextError } = useAuth();

  // Auth form state
  const [authTab, setAuthTab] = useState<"login" | "signup">("login");
  const [loginStudentId, setLoginStudentId] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [signupName, setSignupName] = useState("");
  const [signupStudentId, setSignupStudentId] = useState("");
  const [signupCourse, setSignupCourse] = useState("");
  const [signupYear, setSignupYear] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Student live data
  const [rawReports, setRawReports] = useState<FacilityReport[]>([]);
  const [rawAwards, setRawAwards] = useState<PointAwardDoc[]>([]);
  const [rawNotices, setRawNotices] = useState<StudentNotice[]>([]);
  const [rawKnownIssues, setRawKnownIssues] = useState<FacilityIssue[]>([]);
  const [dataError, setDataError] = useState<string | null>(null);

  // Report form + preserved draft state
  const [composerOpen, setComposerOpen] = useState(false);
  const [building, setBuilding] = useState("");
  const [roomArea, setRoomArea] = useState("");
  const [observedAtLocal, setObservedAtLocal] = useState("");
  const [description, setDescription] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justSubmittedReportId, setJustSubmittedReportId] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [draftLoadedForUid, setDraftLoadedForUid] = useState<string | null>(null);
  const [aiReviewMessage, setAiReviewMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Subscribe to student's reports, awards, notices, and known issue locations
  useEffect(() => {
    if (!authUser) {
      return;
    }

    const unsubReports = subscribeStudentReports(
      authUser.uid,
      (next) => {
        setRawReports(next);
        setDataError(null);
      },
      (err) => setDataError(mapFirebaseError(err)),
    );
    const unsubAwards = subscribeStudentAwards(
      authUser.uid,
      setRawAwards,
      (err) => setDataError(mapFirebaseError(err)),
    );
    const unsubNotices = subscribeStudentNotices(
      authUser.uid,
      setRawNotices,
      (err) => setDataError(mapFirebaseError(err)),
    );
    const unsubIssues = subscribeAllIssues(setRawKnownIssues, () => {});

    return () => {
      unsubReports();
      unsubAwards();
      unsubNotices();
      unsubIssues();
    };
  }, [authUser]);

  const reports = useMemo(() => (authUser ? rawReports : []), [authUser, rawReports]);
  const awards = useMemo(() => (authUser ? rawAwards : []), [authUser, rawAwards]);
  const notices = useMemo(() => (authUser ? rawNotices : []), [authUser, rawNotices]);
  const knownIssues = useMemo(
    () => (authUser ? rawKnownIssues : []),
    [authUser, rawKnownIssues],
  );

  // Auto-save draft whenever fields change
  useEffect(() => {
    if (!authUser || draftLoadedForUid !== authUser.uid) return;
    try {
      const hasContent = Boolean(
        building.trim() || roomArea.trim() || description.trim(),
      );
      if (!hasContent) {
        window.localStorage.removeItem(draftStorageKey(authUser.uid));
        return;
      }
      const draft: ReportDraft = {
        building,
        roomArea,
        observedAtLocal,
        description,
      };
      window.localStorage.setItem(draftStorageKey(authUser.uid), JSON.stringify(draft));
    } catch {
      // Ignore quota errors
    }
  }, [authUser, draftLoadedForUid, building, roomArea, observedAtLocal, description]);

  // Manage local object URL for selected evidence preview without setState in effect
  const filePreviewUrl = useMemo(() => {
    if (!selectedFile) return null;
    return URL.createObjectURL(selectedFile);
  }, [selectedFile]);

  useEffect(() => {
    if (!filePreviewUrl) return;
    return () => {
      URL.revokeObjectURL(filePreviewUrl);
    };
  }, [filePreviewUrl]);

  const hasSavedDraft = useMemo(() => {
    if (!authUser || typeof window === "undefined") return false;
    if (draftLoadedForUid === authUser.uid) {
      return Boolean(building.trim() || roomArea.trim() || description.trim());
    }
    try {
      const raw = window.localStorage.getItem(draftStorageKey(authUser.uid));
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<ReportDraft>;
      return Boolean(parsed.building || parsed.roomArea || parsed.description);
    } catch {
      return false;
    }
  }, [authUser, draftLoadedForUid, building, roomArea, description]);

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

  // Map awards by issueId for quick per-report breakdown
  const awardsByIssue = useMemo(() => {
    const map = new Map<
      string,
      { baseline: PointAwardDoc | null; bonus: PointAwardDoc | null; total: number }
    >();
    for (const award of awards) {
      const current = map.get(award.issueId) ?? {
        baseline: null,
        bonus: null,
        total: 0,
      };
      if (award.kind === "baseline") {
        current.baseline = award;
      } else {
        current.bonus = award;
      }
      current.total = (current.baseline?.points ?? 0) + (current.bonus?.points ?? 0);
      map.set(award.issueId, current);
    }
    return map;
  }, [awards]);

  // Compute authoritative student totals from awards or profile
  const computedTotals = useMemo(() => {
    if (awards.length > 0) {
      let baseline = 0;
      let bonus = 0;
      for (const a of awards) {
        if (a.kind === "baseline") baseline += a.points;
        else bonus += a.points;
      }
      return { baseline, bonus, total: baseline + bonus };
    }
    return {
      baseline: profile?.baselinePoints ?? 0,
      bonus: profile?.bonusPoints ?? 0,
      total: profile?.totalPoints ?? 0,
    };
  }, [awards, profile]);

  // Determine active NightCampusScene state (persists pending/rewarded across refresh)
  const sceneContext = useMemo<{
    state: CampusSceneState;
    pointsEarned: number;
    baselinePoints?: number;
    bonusPoints?: number;
    caption?: string;
  }>(() => {
    if (!authUser) {
      return { state: "idle", pointsEarned: 0 };
    }

    const activeReport =
      (selectedReportId ? reports.find((r) => r.id === selectedReportId) : null) ??
      reports[0] ??
      null;

    if (!activeReport) {
      return { state: "idle", pointsEarned: 0 };
    }

    if (activeReport.status === "approved") {
      const issueAwards = activeReport.issueId
        ? awardsByIssue.get(activeReport.issueId)
        : undefined;
      const basePts =
        issueAwards?.baseline?.points ??
        (activeReport.intensityLevel
          ? getIntensityDefinition(activeReport.intensityLevel).baselinePoints
          : 0);
      const bonusPts = issueAwards?.bonus?.points ?? 0;
      const totalPts = basePts + bonusPts;

      return {
        state: "rewarded",
        pointsEarned: totalPts,
        baselinePoints: basePts,
        bonusPoints: bonusPts,
        caption: `${activeReport.issueTitle ?? activeReport.locationLabel} — ${basePts} baseline${bonusPts > 0 ? ` + ${bonusPts} first-reporter bonus` : ""}`,
      };
    }

    if (justSubmittedReportId && activeReport.id === justSubmittedReportId) {
      return {
        state: "submitted",
        pointsEarned: 0,
        caption: `${activeReport.locationLabel} is now pending admin review.`,
      };
    }

    return {
      state: "pending",
      pointsEarned: 0,
      caption: `${activeReport.locationLabel} — waiting for admin verification.`,
    };
  }, [authUser, reports, selectedReportId, justSubmittedReportId, awardsByIssue]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      await loginWithIdentifier(loginStudentId, loginPassword);
      setLoginPassword("");
    } catch (err) {
      setAuthError(mapFirebaseError(err));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signUpStudent({
        name: signupName,
        studentId: signupStudentId,
        courseProgram: signupCourse,
        yearLevel: signupYear,
        password: signupPassword,
      });
      setSignupPassword("");
    } catch (err) {
      setAuthError(mapFirebaseError(err));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSubmitError(null);

    if (!selectedFile) {
      setSubmitError("Please attach photo or video evidence before submitting.");
      return;
    }

    setSubmitting(true);
    setUploadProgress(0);
    try {
      const { reportId } = await submitFacilityReport({
        student: profile,
        building,
        roomArea,
        description,
        observedAtIso: new Date(observedAtLocal).toISOString(),
        file: selectedFile,
        onUploadProgress: setUploadProgress,
      });

      // Clear draft ONLY after confirmed save
      try {
        window.localStorage.removeItem(draftStorageKey(profile.uid));
      } catch {
        // Ignore storage error
      }
      setBuilding("");
      setRoomArea("");
      setDescription("");
      setObservedAtLocal(getCurrentLocalDateTimeInput());
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setComposerOpen(false);
      setJustSubmittedReportId(reportId);
      setSelectedReportId(reportId);

      // Run AI auto-review in the background without blocking report confirmation
      setAiReviewMessage("AI reviewer is inspecting your photo/video evidence...");
      triggerAiReview(reportId)
        .then((res) => {
          if (res.outcome === "auto_approved") {
            setAiReviewMessage(
              `AI auto-approved your report ("${res.issueTitle ?? "Facility issue"}") — points have been added! Admins can still verify or revoke if needed.`,
            );
          } else if (res.outcome === "needs_admin") {
            setAiReviewMessage(
              "Saved! AI flagged this report for a campus admin to double-check in the review queue.",
            );
          } else {
            setAiReviewMessage(null);
          }
        })
        .catch(() => {
          setAiReviewMessage(null);
        });
    } catch (err) {
      // Preserve every draft field and selected file so student can retry immediately
      setSubmitError(
        `${mapFirebaseError(err)} Your draft and selected file were kept so you can retry.`,
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  }

  function handleOpenComposer() {
    if (authUser && draftLoadedForUid !== authUser.uid) {
      try {
        const raw = window.localStorage.getItem(draftStorageKey(authUser.uid));
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<ReportDraft>;
          setBuilding(parsed.building ?? "");
          setRoomArea(parsed.roomArea ?? "");
          setDescription(parsed.description ?? "");
          setObservedAtLocal(
            parsed.observedAtLocal || getCurrentLocalDateTimeInput(),
          );
        } else {
          setObservedAtLocal(getCurrentLocalDateTimeInput());
        }
      } catch {
        setObservedAtLocal(getCurrentLocalDateTimeInput());
      }
      setDraftLoadedForUid(authUser.uid);
    } else if (!observedAtLocal) {
      setObservedAtLocal(getCurrentLocalDateTimeInput());
    }
    setComposerOpen(true);
    setSubmitError(null);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setSubmitError(null);
    setSelectedFile(file);
  }

  if (!firebaseReady) {
    return (
      <main className="app-shell">
        <header className="top-bar">
          <div className="brand-block">
            <span className="pixel-title brand-title">CCS-SUMMIT</span>
            <span className="brand-sub">Campus Facility Watch</span>
          </div>
          <Link href="/admin" className="nav-link">
            Admin Queue
          </Link>
        </header>
        <section className="card notice-card">
          <h1 className="pixel-title section-title">Firebase Setup Required</h1>
          <p className="muted-copy">
            Add your <code>NEXT_PUBLIC_FIREBASE_*</code> Config variables in Vercel and
            redeploy to activate student sign-up, uploads, and admin review.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <span className="pixel-title brand-title">CCS-SUMMIT</span>
          <span className="brand-sub">Campus Facility Watch</span>
        </div>

        <nav className="top-nav" aria-label="Primary navigation">
          {profile && (
            <span className="points-chip" title="Total verified points">
              <strong>{computedTotals.total}</strong> pts
            </span>
          )}
          <Link href="/admin" className="nav-link">
            {profile?.role === "admin" ? "Admin Queue" : "Admin"}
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
        <section className="card loading-card" aria-live="polite">
          <p className="muted-copy">Connecting to CCS-SUMMIT campus watch...</p>
        </section>
      ) : !authUser ? (
        /* Unauthenticated Student Sign-in / Sign-up */
        <div className="student-grid">
          <section className="primary-column">
            <div className="card hero-auth-card">
              <h1 className="pixel-title hero-heading">Report a Problem</h1>
              <p className="lead-copy">
                Spot a broken sink, flickering lab light, or unsafe hallway fixture? Sign in
                with your Student ID to submit evidence, track admin review, and earn verified
                campus points.
              </p>

              <div className="tab-row" role="tablist" aria-label="Account access">
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "login"}
                  className={`tab-btn ${authTab === "login" ? "is-active" : ""}`}
                  onClick={() => {
                    setAuthTab("login");
                    setAuthError(null);
                  }}
                >
                  Student Login
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "signup"}
                  className={`tab-btn ${authTab === "signup" ? "is-active" : ""}`}
                  onClick={() => {
                    setAuthTab("signup");
                    setAuthError(null);
                  }}
                >
                  New Student Sign-Up
                </button>
              </div>

              {(authError || authContextError) && (
                <div className="alert alert-error" role="alert">
                  {authError ?? authContextError}
                </div>
              )}

              {authTab === "login" ? (
                <form className="form-stack" onSubmit={handleLogin}>
                  <label className="field">
                    <span>Student ID</span>
                    <input
                      id="login-student-id"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="e.g. 2024-00142"
                      value={loginStudentId}
                      onChange={(e) => setLoginStudentId(e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>Password</span>
                    <input
                      id="login-password"
                      type="password"
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                    />
                  </label>

                  <button
                    id="login-submit-btn"
                    type="submit"
                    className="btn-primary"
                    disabled={authBusy}
                  >
                    {authBusy ? "Signing in..." : "Log in to Report"}
                  </button>
                </form>
              ) : (
                <form className="form-stack" onSubmit={handleSignUp}>
                  <label className="field">
                    <span>Full Name</span>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      autoComplete="name"
                      placeholder="e.g. Ana Reyes"
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>Student ID</span>
                    <input
                      id="signup-student-id"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="e.g. 2024-00142"
                      value={signupStudentId}
                      onChange={(e) => setSignupStudentId(e.target.value)}
                    />
                  </label>

                  <div className="field-row">
                    <label className="field">
                      <span>Course / Program</span>
                      <input
                        id="signup-course"
                        type="text"
                        required
                        placeholder="e.g. BS Computer Science"
                        value={signupCourse}
                        onChange={(e) => setSignupCourse(e.target.value)}
                      />
                    </label>

                    <label className="field">
                      <span>Year Level</span>
                      <input
                        id="signup-year"
                        type="text"
                        required
                        placeholder="e.g. 3rd Year"
                        value={signupYear}
                        onChange={(e) => setSignupYear(e.target.value)}
                      />
                    </label>
                  </div>

                  <label className="field">
                    <span>Password</span>
                    <input
                      id="signup-password"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                    />
                  </label>

                  <button
                    id="signup-submit-btn"
                    type="submit"
                    className="btn-primary"
                    disabled={authBusy}
                  >
                    {authBusy ? "Creating account..." : "Create Student Account"}
                  </button>
                </form>
              )}
            </div>
          </section>

          <aside className="artwork-column">
            <NightCampusScene state="idle" />
          </aside>
        </div>
      ) : (
        /* Authenticated Student Homepage — Mobile-first: Report CTA + Status BEFORE Artwork */
        <div className="student-grid">
          <section className="primary-column">
            {/* 1. Primary Action Card */}
            <div className="card action-hero">
              <div className="action-hero__top">
                <div>
                  <p className="eyebrow-tag">
                    {profile?.name ?? "Student"} · {profile?.studentId || "Member"}
                    {profile?.courseProgram ? ` · ${profile.courseProgram}` : ""}
                    {profile?.yearLevel ? ` (${profile.yearLevel})` : ""}
                  </p>
                  <h1 className="pixel-title hero-heading">Report a Problem</h1>
                </div>
                {profile?.role === "admin" && (
                  <Link href="/admin" className="btn-secondary">
                    Open Admin Queue
                  </Link>
                )}
              </div>

              {!composerOpen ? (
                <div className="action-hero__cta-row">
                  <button
                    id="open-report-composer-btn"
                    type="button"
                    className="btn-primary btn-primary--large"
                    onClick={handleOpenComposer}
                  >
                    Report a problem
                  </button>
                  {hasSavedDraft && (
                    <span className="draft-pill">Saved draft ready to finish</span>
                  )}
                </div>
              ) : (
                <form className="form-stack report-form" onSubmit={handleSubmitReport}>
                  <div className="form-header-row">
                    <h2 className="pixel-title sub-heading">New Facility Report</h2>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => setComposerOpen(false)}
                      disabled={submitting}
                    >
                      Close
                    </button>
                  </div>

                  {submitError && (
                    <div className="alert alert-error" role="alert">
                      {submitError}
                    </div>
                  )}

                  <div className="field">
                    <span>Photo or Video Evidence *</span>
                    <input
                      ref={fileInputRef}
                      id="report-evidence-input"
                      type="file"
                      accept="image/*,video/*"
                      onChange={handleFileChange}
                      disabled={submitting}
                    />
                    {selectedFile && filePreviewUrl && (
                      <div className="media-preview">
                        {selectedFile.type.startsWith("video/") ? (
                          <video
                            src={filePreviewUrl}
                            controls
                            playsInline
                            className="media-preview__el"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={filePreviewUrl}
                            alt="Selected facility evidence preview"
                            className="media-preview__el"
                          />
                        )}
                        <div className="media-preview__meta">
                          <span>{selectedFile.name}</span>
                          <span>{formatFileSize(selectedFile.size)}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="field-row">
                    <label className="field">
                      <span>Building *</span>
                      <input
                        id="report-building"
                        type="text"
                        required
                        list="ccs-building-suggestions"
                        placeholder="e.g. CCS Building"
                        value={building}
                        onChange={(e) => setBuilding(e.target.value)}
                        disabled={submitting}
                      />
                      <datalist id="ccs-building-suggestions">
                        {buildingSuggestions.map((b) => (
                          <option key={b} value={b} />
                        ))}
                      </datalist>
                    </label>

                    <label className="field">
                      <span>Room / Area *</span>
                      <input
                        id="report-room"
                        type="text"
                        required
                        list="ccs-room-suggestions"
                        placeholder="e.g. 2F Restroom Sink 2"
                        value={roomArea}
                        onChange={(e) => setRoomArea(e.target.value)}
                        disabled={submitting}
                      />
                      <datalist id="ccs-room-suggestions">
                        {roomSuggestions.map((r) => (
                          <option key={r} value={r} />
                        ))}
                      </datalist>
                    </label>
                  </div>

                  <label className="field">
                    <span>When did you observe it? *</span>
                    <input
                      id="report-observed-at"
                      type="datetime-local"
                      required
                      value={observedAtLocal}
                      onChange={(e) => setObservedAtLocal(e.target.value)}
                      disabled={submitting}
                    />
                    <small className="field-hint">
                      Stored separately from submission time. First-reporter credit always
                      uses the time the system receives your report.
                    </small>
                  </label>

                  <label className="field">
                    <span>Description *</span>
                    <textarea
                      id="report-description"
                      rows={3}
                      required
                      placeholder="Describe what is broken, unsafe, or disrupting class..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      disabled={submitting}
                    />
                  </label>

                  {uploadProgress !== null && (
                    <div className="progress-track" aria-live="polite">
                      <div
                        className="progress-fill"
                        style={{ width: `${uploadProgress}%` }}
                      />
                      <span className="progress-label">Uploading evidence {uploadProgress}%</span>
                    </div>
                  )}

                  <div className="form-actions">
                    <button
                      id="submit-report-btn"
                      type="submit"
                      className="btn-primary"
                      disabled={submitting}
                    >
                      {submitting ? "Sending report..." : "Submit Report"}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {aiReviewMessage && (
              <div className="alert alert-ai" role="status">
                {aiReviewMessage}
              </div>
            )}

            {dataError && (
              <div className="alert alert-error" role="alert">
                {dataError}
              </div>
            )}

            {/* 2. Points Breakdown & Recent Report Status (before artwork on phones) */}
            <section className="card points-card" aria-labelledby="points-heading">
              <div className="card-head">
                <h2 id="points-heading" className="pixel-title sub-heading">
                  Your Points
                </h2>
                <span className="points-total-num">{computedTotals.total} pts</span>
              </div>
              <div className="points-breakdown">
                <div className="points-stat">
                  <span className="stat-label">Baseline awards</span>
                  <strong className="stat-value">{computedTotals.baseline} pts</strong>
                </div>
                <div className="points-stat">
                  <span className="stat-label">First-reporter bonuses</span>
                  <strong className="stat-value stat-value--amber">
                    +{computedTotals.bonus} pts
                  </strong>
                </div>
              </div>
              <p className="field-hint">
                High-confidence valid reports can be auto-approved by AI and audited by campus
                admins. When 2+ distinct students report the same issue, the earliest valid
                submission earns a 20% first-reporter bonus.
              </p>
            </section>

            {/* Recent Reports & Rejection / Revocation Notices */}
            <section className="card history-card" aria-labelledby="recent-reports-heading">
              <div className="card-head">
                <h2 id="recent-reports-heading" className="pixel-title sub-heading">
                  Recent Reports
                </h2>
                <span className="count-caption">
                  {reports.length} active · {notices.length} notice
                  {notices.length === 1 ? "" : "s"}
                </span>
              </div>

              {reports.length === 0 && notices.length === 0 ? (
                <p className="muted-copy">
                  No reports submitted yet. Tap <strong>Report a problem</strong> above to
                  send your first campus report.
                </p>
              ) : (
                <ul className="report-list">
                  {reports.map((report) => {
                    const intensity = report.intensityLevel
                      ? getIntensityDefinition(report.intensityLevel)
                      : null;
                    const issueAwards = report.issueId
                      ? awardsByIssue.get(report.issueId)
                      : undefined;
                    const isSelected =
                      (selectedReportId ?? reports[0]?.id) === report.id;

                    return (
                      <li
                        key={report.id}
                        className={`report-item ${isSelected ? "is-selected" : ""}`}
                      >
                        <button
                          type="button"
                          className="report-item__select"
                          onClick={() => setSelectedReportId(report.id)}
                        >
                          <div className="report-item__top">
                            <span className="report-location">{report.locationLabel}</span>
                            <div className="pill-group">
                              {report.status === "approved" &&
                                report.approvalSource === "ai" && (
                                  <span className="ai-badge">AI Auto-Approved</span>
                                )}
                              <span
                                className={`status-pill status-pill--${report.status}`}
                              >
                                {report.status === "approved"
                                  ? "Approved"
                                  : "Pending review"}
                              </span>
                            </div>
                          </div>

                          <p className="report-desc">{report.description}</p>

                          {report.status === "approved" && intensity && (
                            <div className="award-row">
                              <span className="intensity-badge">
                                {intensity.displayLabel}
                              </span>
                              <span className="award-points">
                                +{issueAwards?.baseline?.points ?? intensity.baselinePoints}{" "}
                                baseline
                                {issueAwards?.bonus ? (
                                  <strong className="bonus-tag">
                                    {" "}
                                    +{issueAwards.bonus.points} first-reporter bonus
                                  </strong>
                                ) : null}
                              </span>
                            </div>
                          )}

                          <div className="report-timestamps">
                            <span>Observed: {formatIsoDateTime(report.observedAtIso)}</span>
                            <span>Submitted: {formatDateTime(report.submittedAtMs)}</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}

                  {notices.map((notice) => (
                    <li key={notice.id} className="report-item report-item--rejected">
                      <div className="report-item__top">
                        <span className="report-location">{notice.locationLabel}</span>
                        <span className="status-pill status-pill--rejected">
                          {notice.type === "revoked"
                            ? "Points revoked (0 pts)"
                            : "Not approved (0 pts)"}
                        </span>
                      </div>
                      <p className="report-desc">{notice.reason}</p>
                      <div className="report-timestamps">
                        <span>Submitted: {formatDateTime(notice.submittedAtMs)}</span>
                        <button
                          type="button"
                          className="text-link-btn"
                          onClick={() => dismissStudentNotice(notice.id).catch(() => {})}
                        >
                          Dismiss
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </section>

          {/* 3. Pixel-Art Campus Artwork & Status Animation (after primary CTA & status on phones) */}
          <aside className="artwork-column">
            <NightCampusScene
              state={sceneContext.state}
              pointsEarned={sceneContext.pointsEarned}
              baselinePoints={sceneContext.baselinePoints}
              bonusPoints={sceneContext.bonusPoints}
              caption={sceneContext.caption}
            />
          </aside>
        </div>
      )}
    </main>
  );
}
