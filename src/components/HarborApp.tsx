"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "./AuthProvider";
import {
  AccountForm,
  AdminApprovedActions,
  AdminReviewForm,
  ReportForm,
} from "./HarborForms";
import { Art, Guide, Icon, Modal, RemoteEvidence, StatusPill } from "./HarborUI";
import { Leaderboard, SemesterCalendar } from "./Leaderboard";
import { formatDateTime, formatIsoDateTime } from "@/lib/format";
import {
  countPendingReportsAtLocation,
  countRecentIssuesAtLocation,
} from "@/lib/location";
import {
  dismissStudentNotice,
  logoutCurrentUser,
  mapFirebaseError,
  setIssueStatus,
  subscribeAllAwards,
  subscribeAllIssues,
  subscribeAllReports,
  subscribeLeaderboardEntries,
  subscribeSemesters,
  subscribeStudentAwards,
  subscribeStudentNotices,
  subscribeStudentReports,
  toggleIssueUrgentFlag,
  toggleReportUrgentFlag,
} from "@/lib/repository";
import { getIntensityDefinition } from "@/lib/scoring";
import type {
  FacilityIssue,
  FacilityReport,
  LeaderboardEntry,
  PointAwardDoc,
  SemesterDoc,
  StudentNotice,
} from "@/lib/types";

export type HarborPage =
  | "Dashboard"
  | "My reports"
  | "Leaderboard"
  | "Rewards"
  | "Admin review";

type HarborDialog =
  | "report"
  | "detail"
  | "profile"
  | "login"
  | "signup"
  | "calendar"
  | null;

type AdminFilter = "Pending" | "Approved" | "AI Auto-Approved" | "Issues" | "All";
type AdminSort = "priority" | "location_freq" | "oldest" | "newest";

const STUDENT_PAGES: HarborPage[] = [
  "Dashboard",
  "My reports",
  "Leaderboard",
  "Rewards",
];

function shortDate(ms: number) {
  if (!ms) return "Just now";
  try {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

export function HarborApp({
  initialPage = "Dashboard",
}: {
  initialPage?: HarborPage;
}) {
  const {
    firebaseReady,
    authUser,
    profile,
    loading,
    error: authError,
  } = useAuth();

  const [page, setPage] = useState<HarborPage>(initialPage);
  const [dialog, setDialog] = useState<HarborDialog>(null);
  const [selectedReportId, setSelectedReportId] = useState("");
  const [justSent, setJustSent] = useState(false);
  const [studentFilter, setStudentFilter] = useState<"All" | "Pending" | "Approved">("All");
  const [adminFilter, setAdminFilter] = useState<AdminFilter>("Pending");
  const [adminSort, setAdminSort] = useState<AdminSort>("priority");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(0);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);

  // Live Firestore collections
  const [rawStudentReports, setRawStudentReports] = useState<FacilityReport[]>([]);
  const [rawStudentAwards, setRawStudentAwards] = useState<PointAwardDoc[]>([]);
  const [rawStudentNotices, setRawStudentNotices] = useState<StudentNotice[]>([]);
  const [rawAllReports, setRawAllReports] = useState<FacilityReport[]>([]);
  const [rawIssues, setRawIssues] = useState<FacilityIssue[]>([]);
  const [rawAllAwards, setRawAllAwards] = useState<PointAwardDoc[]>([]);
  const [rawLeaderboard, setRawLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [rawSemesters, setRawSemesters] = useState<SemesterDoc[]>([]);

  const isAdmin = Boolean(authUser && profile?.role === "admin");

  // Subscribe to student-scoped + shared campus collections when authenticated
  useEffect(() => {
    if (!authUser) return;

    const unsubs = [
      subscribeStudentReports(
        authUser.uid,
        (next) => {
          setRawStudentReports(next);
          setNowMs(Date.now());
          setError("");
        },
        (err) => setError(mapFirebaseError(err)),
      ),
      subscribeStudentAwards(
        authUser.uid,
        setRawStudentAwards,
        (err) => setError(mapFirebaseError(err)),
      ),
      subscribeStudentNotices(
        authUser.uid,
        setRawStudentNotices,
        (err) => setError(mapFirebaseError(err)),
      ),
      subscribeAllIssues((next) => {
        setRawIssues(next);
        setNowMs(Date.now());
      }),
      subscribeAllAwards(
        (next) => {
          setRawAllAwards(next);
          setNowMs(Date.now());
        },
        () => {},
      ),
      subscribeLeaderboardEntries(setRawLeaderboard, () => {}),
      subscribeSemesters(
        (next) => {
          setRawSemesters(next);
          setNowMs(Date.now());
        },
        () => {},
      ),
    ];

    let active = true;
    authUser
      .getIdToken()
      .then((token) =>
        fetch("/api/leaderboard", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
      )
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            awards?: PointAwardDoc[];
            entries?: LeaderboardEntry[];
            semesters?: SemesterDoc[];
          } | null,
        ) => {
          if (!active || !data) return;
          if (data.awards) setRawAllAwards(data.awards);
          if (data.entries) setRawLeaderboard(data.entries);
          if (data.semesters) setRawSemesters(data.semesters);
          setNowMs(Date.now());
        },
      )
      .catch(() => {});

    return () => {
      active = false;
      for (const unsub of unsubs) unsub();
    };
  }, [authUser, page, feedback]);

  // Subscribe to all reports when signed in as an admin
  useEffect(() => {
    if (!isAdmin) return;
    return subscribeAllReports(
      (next) => {
        setRawAllReports(next);
        setNowMs(Date.now());
      },
      (err) => setError(mapFirebaseError(err)),
    );
  }, [isAdmin]);

  const myReports = useMemo(
    () => (authUser ? rawStudentReports : []),
    [authUser, rawStudentReports],
  );
  const myAwards = useMemo(
    () => (authUser ? rawStudentAwards : []),
    [authUser, rawStudentAwards],
  );
  const myNotices = useMemo(
    () => (authUser ? rawStudentNotices : []),
    [authUser, rawStudentNotices],
  );
  const allReports = useMemo(
    () => (isAdmin ? rawAllReports : []),
    [isAdmin, rawAllReports],
  );
  const issues = useMemo(
    () => (authUser ? rawIssues : []),
    [authUser, rawIssues],
  );
  const allAwards = useMemo(
    () => (authUser ? rawAllAwards : []),
    [authUser, rawAllAwards],
  );
  const leaderboardEntries = useMemo(
    () => (authUser ? rawLeaderboard : []),
    [authUser, rawLeaderboard],
  );
  const semesters = useMemo(
    () => (authUser ? rawSemesters : []),
    [authUser, rawSemesters],
  );

  // Per-issue award breakdown for the signed-in student
  const myAwardsByIssue = useMemo(() => {
    const map = new Map<
      string,
      { baseline: number; bonus: number; total: number }
    >();
    for (const a of myAwards) {
      const cur = map.get(a.issueId) ?? { baseline: 0, bonus: 0, total: 0 };
      if (a.kind === "baseline") cur.baseline += a.points;
      else cur.bonus += a.points;
      cur.total = cur.baseline + cur.bonus;
      map.set(a.issueId, cur);
    }
    return map;
  }, [myAwards]);

  const totals = useMemo(() => {
    if (myAwards.length > 0) {
      let baseline = 0;
      let bonus = 0;
      for (const a of myAwards) {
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
  }, [myAwards, profile]);

  const pendingMineCount = useMemo(
    () => myReports.filter((r) => r.status === "pending").length,
    [myReports],
  );

  const initials = useMemo(() => {
    const label = profile?.name ?? authUser?.email ?? "";
    if (!label) return "•";
    return label
      .split(/\s+/)
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }, [profile?.name, authUser?.email]);

  const navPages = useMemo<HarborPage[]>(
    () => (isAdmin ? [...STUDENT_PAGES, "Admin review"] : STUDENT_PAGES),
    [isAdmin],
  );

  const visibleStudentReports = useMemo(
    () =>
      myReports.filter((r) => {
        if (studentFilter === "All") return true;
        return studentFilter === "Approved"
          ? r.status === "approved"
          : r.status === "pending";
      }),
    [myReports, studentFilter],
  );

  const sortedAdminReports = useMemo(() => {
    const filtered = allReports.filter((r) => {
      if (adminFilter === "Pending") return r.status === "pending";
      if (adminFilter === "Approved") return r.status === "approved";
      if (adminFilter === "AI Auto-Approved")
        return r.status === "approved" && r.approvalSource === "ai";
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (adminSort === "oldest") return a.submittedAtMs - b.submittedAtMs;
      if (adminSort === "newest") return b.submittedAtMs - a.submittedAtMs;

      const freqA = countRecentIssuesAtLocation(issues, a.locationKey, nowMs);
      const freqB = countRecentIssuesAtLocation(issues, b.locationKey, nowMs);

      if (adminSort === "location_freq") {
        if (freqB !== freqA) return freqB - freqA;
        return a.submittedAtMs - b.submittedAtMs;
      }

      if (a.urgentFlag !== b.urgentFlag) return a.urgentFlag ? -1 : 1;
      if (freqB !== freqA) return freqB - freqA;
      return a.submittedAtMs - b.submittedAtMs;
    });
  }, [allReports, adminFilter, adminSort, issues, nowMs]);

  const targetReport = useMemo(() => {
    if (!selectedReportId) return null;
    return (
      allReports.find((r) => r.id === selectedReportId) ??
      myReports.find((r) => r.id === selectedReportId) ??
      null
    );
  }, [selectedReportId, allReports, myReports]);

  function navigate(next: HarborPage) {
    setPage(next);
    setDialog(null);
    if (typeof window !== "undefined") {
      window.scrollTo(0, 0);
    }
  }

  function openReportDetail(r: FacilityReport) {
    setSelectedReportId(r.id);
    setJustSent(false);
    setDialog("detail");
  }

  function openReportComposer() {
    if (!authUser) {
      setDialog("login");
      return;
    }
    setDialog("report");
  }

  function renderReportRow(r: FacilityReport, showStudent = false) {
    const isApproved = r.status === "approved";
    const aiFlagged = !isApproved && r.aiReview;
    return (
      <button
        className="report-row"
        key={r.id}
        type="button"
        onClick={() => openReportDetail(r)}
      >
        <span className={`row-art art-${r.icon}`}>
          <Art name={r.icon} size={34} />
        </span>
        <span className="row-copy">
          <strong>
            {r.title}
            {r.urgentFlag && <span className="urgent-chip">Urgent</span>}
          </strong>
          <small>
            <Icon name="pin" />
            {r.locationLabel}
            <span>·</span>
            {shortDate(r.submittedAtMs)}
            {showStudent && (
              <>
                <span>·</span>
                {r.studentName} ({r.studentId})
              </>
            )}
            {aiFlagged && (
              <>
                <span>·</span>
                <span className="ai-inline-flag">
                  AI: {r.aiReview?.verdict} ({Math.round((r.aiReview?.confidence ?? 0) * 100)}%)
                </span>
              </>
            )}
          </small>
        </span>
        <StatusPill
          approved={isApproved}
          aiApproved={isApproved && r.approvalSource === "ai"}
        />
        <span className="chevron" aria-hidden="true">
          ›
        </span>
      </button>
    );
  }

  const stats = [
    { name: "My lifetime points", num: totals.total, art: "coin", tone: "gold" },
    { name: "Reports sent", num: myReports.length, art: "bottle", tone: "aqua" },
    { name: "Pending review", num: pendingMineCount, art: "scroll", tone: "lilac" },
  ];

  const myBadges = useMemo(
    () =>
      authUser
        ? semesters.filter((t) =>
            t.winners?.some((w) => w.uid === authUser.uid),
          )
        : [],
    [semesters, authUser],
  );

  if (!firebaseReady) {
    return (
      <>
        <header className="top">
          <div className="top-inner">
            <div className="brand">
              <Art name="lighthouse" size={40} />
              <span>CCS-SUMMIT</span>
            </div>
          </div>
        </header>
        <main>
          <section className="panel padded">
            <h1>Firebase Setup Needed</h1>
            <p>
              Save the <code>NEXT_PUBLIC_FIREBASE_*</code> Config variables in
              Vercel and redeploy to activate Campus Harbor.
            </p>
          </section>
        </main>
      </>
    );
  }

  return (
    <>
      <header className="top">
        <div className="top-inner">
          <button
            type="button"
            className="brand"
            onClick={() => navigate("Dashboard")}
          >
            <Art name="lighthouse" size={40} />
            <span>CCS-SUMMIT</span>
          </button>

          <nav aria-label="Main navigation">
            {navPages.map((p) => (
              <button
                key={p}
                type="button"
                aria-current={page === p ? "page" : undefined}
                onClick={() => navigate(p)}
              >
                <Icon name={p} />
                {p}
              </button>
            ))}
          </nav>

          <button
            type="button"
            className="profile-button"
            aria-label="Open profile and account options"
            onClick={() => setDialog(authUser ? "profile" : "login")}
          >
            <span className="avatar">{initials}</span>
            <span className="profile-name">
              {profile?.name ?? (authUser ? "Account" : "Log in")}
            </span>
            <Icon name="down" />
          </button>
        </div>
      </header>

      <main>
        {(error || authError) && <p role="alert">{error || authError}</p>}
        {feedback && (
          <p className="status-banner" role="status">
            {feedback}
          </p>
        )}

        {loading ? (
          <section className="panel padded">
            <p className="muted">Connecting to CCS-SUMMIT Campus Harbor…</p>
          </section>
        ) : page === "Leaderboard" ? (
          !authUser ? (
            <section className="panel padded">
              <h1>Leaderboard</h1>
              <p>Sign in with your Student ID to view live campus standings and Hall of Fame winners.</p>
              <button
                type="button"
                className="primary"
                onClick={() => setDialog("login")}
              >
                Log in to view leaderboard
              </button>
            </section>
          ) : (
            <Leaderboard
              semesters={semesters}
              awards={allAwards}
              entries={leaderboardEntries}
              currentUid={authUser.uid}
              nowMs={nowMs}
              isAdmin={isAdmin}
            />
          )
        ) : page === "Dashboard" ? (
          <>
            <section className="hero">
              <div className="hero-content">
                <span className="eyebrow hero-label">
                  <i /> Student dashboard
                </span>
                <h1>Campus Harbor</h1>
                <p>
                  Spot a campus issue? Send a report, earn points,
                  <br className="wide" /> and help keep your campus shipshape.
                </p>
                <button
                  type="button"
                  className="primary"
                  onClick={openReportComposer}
                >
                  <Icon name="plus" /> Report a problem
                </button>
              </div>
            </section>

            <section className="stats" aria-label="Your reporting statistics">
              {stats.map((s) => (
                <div className={`stat ${s.tone}`} key={s.name}>
                  <div className="stat-art">
                    <Art name={s.art} size={46} />
                  </div>
                  <div>
                    <span className="stat-name">{s.name}</span>
                    <strong>
                      {s.num}
                      {s.art === "coin" && <em>PTS</em>}
                    </strong>
                  </div>
                </div>
              ))}
            </section>

            <div className="dashboard-grid">
              <section className="panel">
                <div className="panel-head">
                  <div className="section-title">
                    <span className="marker" />
                    <h2>Recent reports</h2>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      authUser ? navigate("My reports") : setDialog("login")
                    }
                  >
                    {authUser ? "View all" : "Log in"} <Icon name="arrow" />
                  </button>
                </div>

                {!authUser ? (
                  <div className="empty">
                    <p>
                      Sign in with your Student ID to submit facility reports
                      and track approval status.
                    </p>
                    <div className="actions">
                      <button
                        type="button"
                        className="primary compact"
                        onClick={() => setDialog("login")}
                      >
                        Student login
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setDialog("signup")}
                      >
                        Create account
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {myReports.slice(0, 4).map((r) => renderReportRow(r))}
                    {myNotices.slice(0, 2).map((n) => (
                      <div className="report-row notice-row" key={n.id}>
                        <span className="row-art">
                          <Art name="scroll" size={30} />
                        </span>
                        <span className="row-copy">
                          <strong>{n.locationLabel}</strong>
                          <small>{n.reason}</small>
                        </span>
                        <span className="pill rejected">
                          <i />
                          {n.type === "revoked"
                            ? "Revoked (0 pts)"
                            : "Not approved (0 pts)"}
                        </span>
                      </div>
                    ))}
                    {myReports.length === 0 && myNotices.length === 0 && (
                      <p className="empty">
                        Your submitted reports will appear here.
                      </p>
                    )}
                  </>
                )}
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div className="section-title">
                    <span className="marker amber" />
                    <h2>Reward guide</h2>
                  </div>
                  <Art name="chest" size={30} />
                </div>
                <Guide />
              </section>
            </div>
          </>
        ) : page === "Rewards" ? (
          <>
            <div className="page-head">
              <span className="eyebrow">Student rewards</span>
              <h1>Your rewards</h1>
            </div>
            <div className="dashboard-grid">
              <section className="panel padded">
                <Art name="chest" size={64} />
                <h2>{totals.total} total points</h2>
                <div className="points-split">
                  <span>
                    Baseline: <strong>{totals.baseline} pts</strong>
                  </span>
                  <span>
                    First-reporter bonus: <strong>+{totals.bonus} pts</strong>
                  </span>
                </div>
                <p>
                  Earn the fixed baseline when your report is validated. The
                  first reporter receives a one-time 20% bonus when a second
                  distinct student confirms the same issue.
                </p>
                <h3>Award history</h3>
                {myReports
                  .filter((r) => r.status === "approved" && r.issueId)
                  .map((r) => {
                    const a = r.issueId ? myAwardsByIssue.get(r.issueId) : undefined;
                    const basePts =
                      a?.baseline ??
                      (r.intensityLevel
                        ? getIntensityDefinition(r.intensityLevel).baselinePoints
                        : 0);
                    const bonusPts = a?.bonus ?? 0;
                    return (
                      <div className="ledger" key={r.id}>
                        <div>
                          <strong>{r.issueTitle ?? r.title}</strong>
                          <small>{r.locationLabel}</small>
                        </div>
                        <small>
                          +{basePts} baseline
                          {bonusPts > 0
                            ? ` · +${bonusPts} first-reporter bonus`
                            : ""}
                        </small>
                      </div>
                    );
                  })}
                {!myReports.some((r) => r.status === "approved") && (
                  <p className="muted">No points earned yet.</p>
                )}
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>Reward guide</h2>
                </div>
                <Guide expanded />
              </section>
            </div>
          </>
        ) : page === "My reports" ? (
          <>
            <div className="page-head">
              <span className="eyebrow">Student logbook</span>
              <h1>My reports</h1>
            </div>
            {!authUser ? (
              <section className="panel padded">
                <p>Sign in with your Student ID to view your submitted reports.</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => setDialog("login")}
                >
                  Student login
                </button>
              </section>
            ) : (
              <section className="panel">
                <div className="panel-head wrap">
                  <div className="filters" aria-label="Report status">
                    {(["All", "Pending", "Approved"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={studentFilter === f}
                        onClick={() => setStudentFilter(f)}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="primary compact"
                    onClick={openReportComposer}
                  >
                    <Icon name="plus" /> Report a problem
                  </button>
                </div>

                {visibleStudentReports.map((r) => renderReportRow(r))}

                {studentFilter === "All" &&
                  myNotices.map((n) => (
                    <div className="report-row notice-row" key={n.id}>
                      <span className="row-art">
                        <Art name="scroll" size={30} />
                      </span>
                      <span className="row-copy">
                        <strong>{n.locationLabel}</strong>
                        <small>{n.reason}</small>
                      </span>
                      <span className="pill rejected">
                        <i />
                        {n.type === "revoked"
                          ? "Points revoked (0 pts)"
                          : "Not approved (0 pts)"}
                      </span>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => dismissStudentNotice(n.id).catch(() => {})}
                      >
                        Dismiss
                      </button>
                    </div>
                  ))}

                {visibleStudentReports.length === 0 &&
                  (studentFilter !== "All" || myNotices.length === 0) && (
                    <p className="empty">
                      No{" "}
                      {studentFilter === "All" ? "" : studentFilter.toLowerCase()}{" "}
                      reports to show.
                    </p>
                  )}
              </section>
            )}
          </>
        ) : (
          /* ADMIN REVIEW WORKSPACE */
          <>
            <div className="page-head">
              <span className="eyebrow">Campus administration</span>
              <h1>Admin review</h1>
            </div>

            {!authUser ? (
              <section className="panel padded">
                <h2>Admin Sign-In Required</h2>
                <p>
                  Sign in with an admin account whose Firestore{" "}
                  <code>users/&#123;uid&#125;</code> document has{" "}
                  <code>role: &quot;admin&quot;</code>.
                </p>
                <AccountForm
                  signup={false}
                  adminHint
                  done={() => setDialog(null)}
                  switchMode={() => setDialog("signup")}
                />
              </section>
            ) : !isAdmin ? (
              <section className="panel padded">
                <h2>Admin Role Required</h2>
                <p>
                  Signed in as <strong>{profile?.name ?? authUser.email}</strong>{" "}
                  (role: <code>{profile?.role ?? "student"}</code>).
                </p>
                <p className="muted">
                  To grant admin access in Firebase Console → Firestore Database,
                  open <code>users/{authUser.uid}</code> and set{" "}
                  <code>role</code> to <code>admin</code>.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="primary compact"
                    onClick={() => navigate("Dashboard")}
                  >
                    Back to Dashboard
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => logoutCurrentUser()}
                  >
                    Sign out &amp; switch account
                  </button>
                </div>
              </section>
            ) : (
              <section className="panel">
                <div className="panel-head wrap">
                  <div className="filters" aria-label="Admin queue filter">
                    {(
                      [
                        "Pending",
                        "Approved",
                        "AI Auto-Approved",
                        "Issues",
                        "All",
                      ] as const
                    ).map((f) => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={adminFilter === f}
                        onClick={() => setAdminFilter(f)}
                      >
                        {f}
                      </button>
                    ))}
                  </div>

                  <div className="admin-head-tools">
                    {adminFilter !== "Issues" && (
                      <select
                        className="sort-select"
                        aria-label="Sort queue"
                        value={adminSort}
                        onChange={(e) => setAdminSort(e.target.value as AdminSort)}
                      >
                        <option value="priority">Sort: Urgent &amp; 30d frequency</option>
                        <option value="location_freq">Sort: 30d location issues</option>
                        <option value="oldest">Sort: Oldest first</option>
                        <option value="newest">Sort: Newest first</option>
                      </select>
                    )}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setDialog("calendar")}
                    >
                      Semester calendar
                    </button>
                  </div>
                </div>

                {adminFilter === "Issues" ? (
                  issues.length === 0 ? (
                    <p className="empty">No validated issues yet.</p>
                  ) : (
                    issues.map((issue) => {
                      const def = getIntensityDefinition(issue.intensityLevel);
                      const pendingAtLoc = countPendingReportsAtLocation(
                        allReports,
                        issue.locationKey,
                      );
                      const recentAtLoc = countRecentIssuesAtLocation(
                        issues,
                        issue.locationKey,
                        nowMs,
                      );
                      const busy = busyIssueId === issue.id;
                      return (
                        <div className="issue-row" key={issue.id}>
                          <div className="issue-row__top">
                            <div>
                              <strong>
                                {issue.title}
                                {issue.urgent && (
                                  <span className="urgent-chip">Urgent</span>
                                )}
                              </strong>
                              <small>
                                {issue.locationLabel} · {def.displayLabel} ·{" "}
                                {issue.issueTotalPoints} total pts
                              </small>
                            </div>
                            <span
                              className={`pill ${
                                issue.status === "resolved" ? "approved" : "pending"
                              }`}
                            >
                              <i />
                              {issue.status === "resolved" ? "Resolved" : "Unresolved"}
                            </span>
                          </div>

                          <div className="issue-metrics">
                            <small>
                              <strong>Students reporting this issue:</strong>{" "}
                              {issue.distinctStudentCount} validated
                            </small>
                            <small>
                              <strong>Pending at location:</strong> {pendingAtLoc}
                            </small>
                            <small>
                              <strong>Recent issues (30d):</strong> {recentAtLoc}
                            </small>
                            {issue.bonusWinnerName && (
                              <small>
                                <strong>First-reporter bonus (+{issue.bonusAmount}):</strong>{" "}
                                {issue.bonusWinnerName}
                              </small>
                            )}
                          </div>

                          <div className="actions">
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={async () => {
                                setBusyIssueId(issue.id);
                                try {
                                  await toggleIssueUrgentFlag(issue.id, !issue.urgent);
                                } finally {
                                  setBusyIssueId(null);
                                }
                              }}
                            >
                              {issue.urgent ? "Clear urgent" : "Mark urgent"}
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={async () => {
                                setBusyIssueId(issue.id);
                                try {
                                  await setIssueStatus(
                                    issue.id,
                                    issue.status === "open" ? "resolved" : "open",
                                  );
                                } finally {
                                  setBusyIssueId(null);
                                }
                              }}
                            >
                              {issue.status === "open"
                                ? "Mark resolved"
                                : "Reopen issue"}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : sortedAdminReports.length === 0 ? (
                  <p className="empty">
                    No {adminFilter === "All" ? "" : adminFilter.toLowerCase()}{" "}
                    reports to show.
                  </p>
                ) : (
                  sortedAdminReports.map((r) => renderReportRow(r, true))
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer>
        <span>
          <Art name="lighthouse" size={21} /> CCS-SUMMIT
        </span>
        <button
          type="button"
          className="text-button"
          onClick={() => navigate("Admin review")}
        >
          Admin review <Icon name="arrow" />
        </button>
      </footer>

      {/* MODALS */}
      {dialog === "calendar" && isAdmin && (
        <Modal title="Semester calendar" onClose={() => setDialog(null)}>
          <SemesterCalendar
            semesters={semesters}
            awards={allAwards}
            entries={leaderboardEntries}
            nowMs={nowMs}
          />
        </Modal>
      )}

      {dialog === "profile" && authUser && (
        <Modal title="Student profile" onClose={() => setDialog(null)}>
          <div className="modal-body">
            <span className="avatar">{initials}</span>
            <h3>{profile?.name ?? authUser.email}</h3>
            <p>
              {profile?.studentId ? `${profile.studentId} · ` : ""}
              {profile?.courseProgram || (profile?.role === "admin" ? "Campus Admin" : "Student")}
              {profile?.yearLevel ? ` · Year ${profile.yearLevel}` : ""}
            </p>
            {myBadges.map((t) => (
              <div key={t.id} className="award-note">
                <Art name="chest" size={28} />
                <span>
                  <strong>Most Contributor Award</strong>
                  <small className="term-dates">{t.name}</small>
                </span>
              </div>
            ))}
            <div className="actions">
              {isAdmin && (
                <button
                  type="button"
                  className="primary compact"
                  onClick={() => navigate("Admin review")}
                >
                  Open Admin Review
                </button>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => setDialog("signup")}
              >
                Create account
              </button>
              <button
                type="button"
                className="text-button"
                onClick={async () => {
                  await logoutCurrentUser();
                  setDialog("login");
                }}
              >
                Switch account
              </button>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={async () => {
                await logoutCurrentUser();
                setDialog(null);
                navigate("Dashboard");
              }}
            >
              Log out
            </button>
          </div>
        </Modal>
      )}

      {(dialog === "login" || dialog === "signup") && (
        <Modal
          title={dialog === "signup" ? "Create account" : "Student login"}
          onClose={() => setDialog(null)}
        >
          <AccountForm
            key={dialog}
            signup={dialog === "signup"}
            switchMode={() =>
              setDialog(dialog === "signup" ? "login" : "signup")
            }
            done={() => {
              setDialog(null);
              if (page !== "Admin review") navigate("Dashboard");
            }}
          />
        </Modal>
      )}

      {dialog === "report" && profile && (
        <Modal title="Report a problem" onClose={() => setDialog(null)}>
          <ReportForm
            student={profile}
            knownIssues={issues}
            onSubmitted={(id) => {
              setSelectedReportId(id);
              setJustSent(true);
              setFeedback("Report received. AI reviewer is checking your evidence…");
              setDialog("detail");
            }}
            onAiReviewDone={(res) => {
              if (res.outcome === "auto_approved") {
                setFeedback(
                  `AI auto-approved "${res.issueTitle ?? "your report"}" — points added!`,
                );
              } else if (res.outcome === "needs_admin") {
                setFeedback(
                  "Report saved as Pending review for a campus admin to verify.",
                );
              } else {
                setFeedback("");
              }
            }}
          />
        </Modal>
      )}

      {dialog === "detail" && targetReport && (
        <Modal
          title={justSent ? "Report received" : "Report details"}
          onClose={() => setDialog(null)}
        >
          <div className="modal-body">
            <div
              className={`sea ${
                targetReport.status === "approved"
                  ? "rewarded"
                  : justSent
                    ? "launched"
                    : "drifting"
              }`}
            >
              <Art
                name={targetReport.status === "approved" ? "chest" : "bottle"}
                size={60}
              />
              <span>
                {targetReport.status === "approved"
                  ? "Treasure received"
                  : justSent
                    ? "Bottle sent to sea · Report received."
                    : "Drifting · Pending review"}
              </span>
            </div>

            <h3>{targetReport.issueTitle ?? targetReport.title}</h3>
            <div className="actions">
              <StatusPill
                approved={targetReport.status === "approved"}
                aiApproved={
                  targetReport.status === "approved" &&
                  targetReport.approvalSource === "ai"
                }
              />
              {isAdmin && targetReport.status === "pending" && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    toggleReportUrgentFlag(
                      targetReport.id,
                      !targetReport.urgentFlag,
                    )
                  }
                >
                  {targetReport.urgentFlag ? "Unmark urgent" : "Prioritize urgent"}
                </button>
              )}
            </div>

            <p>{targetReport.description}</p>

            <dl>
              <div>
                <dt>Location</dt>
                <dd>{targetReport.locationLabel}</dd>
              </div>
              <div>
                <dt>Observed</dt>
                <dd>{formatIsoDateTime(targetReport.observedAtIso)}</dd>
              </div>
              <div>
                <dt>Submitted</dt>
                <dd>{formatDateTime(targetReport.submittedAtMs)}</dd>
              </div>
              {isAdmin && (
                <div>
                  <dt>Reporter</dt>
                  <dd>
                    {targetReport.studentName} ({targetReport.studentId})
                  </dd>
                </div>
              )}
            </dl>

            <RemoteEvidence
              mediaUrl={targetReport.mediaUrl}
              mediaType={targetReport.mediaType}
              alt={`Evidence for ${targetReport.locationLabel}`}
            />

            {targetReport.status === "approved" &&
              targetReport.intensityLevel && (
                <div className="award-note">
                  <Art name="coin" size={28} />
                  <span>
                    {getIntensityDefinition(targetReport.intensityLevel).displayLabel} ·{" "}
                    {(() => {
                      const mineAward = targetReport.issueId
                        ? myAwardsByIssue.get(targetReport.issueId)
                        : undefined;
                      const def = getIntensityDefinition(targetReport.intensityLevel);
                      const pts = mineAward?.total ?? def.baselinePoints;
                      return `+${pts} pts${
                        mineAward?.bonus
                          ? ` (${mineAward.baseline} baseline + ${mineAward.bonus} first-reporter bonus)`
                          : ""
                      }`;
                    })()}
                  </span>
                </div>
              )}

            {isAdmin && authUser && targetReport.status === "pending" && (
              <AdminReviewForm
                report={targetReport}
                allReports={allReports}
                issues={issues}
                adminUid={authUser.uid}
                nowMs={nowMs}
                onDone={(msg) => {
                  setFeedback(msg);
                  setDialog(null);
                }}
              />
            )}

            {isAdmin && authUser && targetReport.status === "approved" && (
              <AdminApprovedActions
                report={targetReport}
                adminUid={authUser.uid}
                onDone={(msg) => {
                  setFeedback(msg);
                  setDialog(null);
                }}
              />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
