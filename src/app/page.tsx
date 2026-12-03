"use client";
import { useEffect, useState, useCallback } from "react";
import {
  award,
  initialHarbor,
  levels,
  saveDemo,
  balances,
  termBounds,
} from "@/lib/harbor-demo";
import type { Harbor, Report } from "@/lib/harbor-demo";
import { Art, Evidence, Guide, Icon, Modal } from "@/components/HarborUI";
import { AccountForm, ReportForm, ReviewForm } from "@/components/HarborForms";

import { Leaderboard, SemesterCalendar } from "@/components/Leaderboard";

type Page =
  | "Leaderboard"
  | "Dashboard"
  | "My reports"
  | "Rewards"
  | "Admin review";
type Dialog =
  | "calendar"
  | "report"
  | "login"
  | "signup"
  | "profile"
  | "detail"
  | null;
const pages: Page[] = ["Dashboard", "My reports", "Rewards", "Leaderboard"];
const date = (time: number | string) =>
  new Date(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Manila",
  });
function total(r: Report, reports: Report[]) {
  const a = award(r, reports);
  return a.base + a.bonus;
}
function Pill({ approved }: { approved: boolean }) {
  return (
    <span className={"pill " + (approved ? "approved" : "pending")}>
      <i />
      {approved ? "Approved" : "Pending"}
    </span>
  );
}

export default function Home() {
  const [state, setState] = useState(() => initialHarbor(1796256000000));
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<Page>("Dashboard");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selected, setSelected] = useState("");
  const [sent, setSent] = useState(false);
  const [filter, setFilter] = useState("All");
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const refresh = useCallback(async () => {
    const current = await saveDemo((s) => s, false);
    setState(current);
    setNow(Date.now());
    setReady(true);
    return current;
  }, []);
  useEffect(() => {
    const onError = () => setError("Could not read the local demo database.");
    const sync = () => {
      void refresh().catch(onError);
    };
    void refresh()
      .then((s) => {
        if (!s.active) setDialog("login");
      })
      .catch(onError);
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("campus-harbor-updates")
        : null;
    channel?.addEventListener("message", sync);
    window.addEventListener("focus", sync);
    return () => {
      channel?.close();
      window.removeEventListener("focus", sync);
    };
  }, [refresh]);
  useEffect(() => {
    if (!ready) return;
    const boundaries = (state.semesters ?? [])
      .flatMap((t) => Object.values(termBounds(t)))
      .filter((t) => t > now);
    if (!boundaries.length) return;
    const id = window.setTimeout(
      () => {
        void refresh().catch(() => setError("Could not refresh the semester."));
      },
      Math.min(2147483647, Math.max(0, Math.min(...boundaries) - Date.now())),
    );
    return () => window.clearTimeout(id);
  }, [now, ready, refresh, state.semesters]);
  async function commit(change: (s: Harbor) => Harbor) {
    setState(await saveDemo(change));
    setNow(Date.now());
  }
  const user = state.students.find((u) => u.id === state.active);
  const mine = state.reports
    .filter((r) => r.author === state.active)
    .sort((a, b) => b.time - a.time);
  const points = (user && balances(state.reports).get(user.id)) ?? 0;
  const pending = mine.filter((r) => !r.issue).length;
  const target = state.reports.find((r) => r.id === selected);
  const initials =
    user?.name
      .split(/\s+/)
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() ?? "•";
  function navigate(next: Page) {
    setPage(next);
    setDialog(null);
    setFilter(next === "Admin review" ? "Pending" : "All");
    window.scrollTo(0, 0);
  }
  function detail(r: Report) {
    setSelected(r.id);
    setSent(false);
    setDialog("detail");
  }
  function report() {
    setDialog(user ? "report" : "login");
  }
  const renderRow = (r: Report) => (
    <button className="report-row" key={r.id} onClick={() => detail(r)}>
      <span className={"row-art art-" + r.icon}>
        <Art name={r.icon} size={34} />
      </span>
      <span className="row-copy">
        <strong>{r.title}</strong>
        <small>
          <Icon name="pin" />
          {r.location}
          <span>·</span>
          {date(r.time)}
        </small>
      </span>
      <Pill approved={!!r.issue} />
      <span className="chevron" aria-hidden="true">
        ›
      </span>
    </button>
  );
  const stats = [
    { name: "My lifetime points", num: points, art: "coin", tone: "gold" },
    { name: "Reports sent", num: mine.length, art: "bottle", tone: "aqua" },
    { name: "Pending review", num: pending, art: "scroll", tone: "lilac" },
  ];
  const list =
    page === "Admin review"
      ? [...state.reports].sort((a, b) => b.time - a.time)
      : mine;
  const visible = list.filter(
    (r) => filter === "All" || (filter === "Approved" ? !!r.issue : !r.issue),
  );
  return (
    <>
      <header className="top">
        <div className="top-inner">
          <button className="brand" onClick={() => navigate("Dashboard")}>
            <Art name="lighthouse" size={40} />
            <span>CCS-SUMMIT</span>
          </button>
          <nav aria-label="Main navigation">
            {pages.map((p) => (
              <button
                key={p}
                aria-current={page === p ? "page" : undefined}
                onClick={() => navigate(p)}
              >
                <Icon name={p} />
                {p}
              </button>
            ))}
          </nav>
          <button
            className="profile-button"
            aria-label="Open profile and demo options"
            onClick={() => setDialog(user ? "profile" : "login")}
          >
            <span className="avatar">{initials}</span>
            <span className="profile-name">{user?.name ?? "Log in"}</span>
            <Icon name="down" />
          </button>
        </div>
      </header>
      <main>
        {error && <p role="alert">{error}</p>}
        {page === "Leaderboard" ? (
          <Leaderboard state={state} now={now} />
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
                <button className="primary" onClick={report} disabled={!ready}>
                  <Icon name="plus" /> Report a problem
                </button>
              </div>
            </section>
            <section className="stats" aria-label="Your reporting statistics">
              {stats.map((s) => (
                <div className={"stat " + s.tone} key={s.name}>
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
                    className="text-button"
                    onClick={() => navigate("My reports")}
                  >
                    View all <Icon name="arrow" />
                  </button>
                </div>
                {mine.slice(0, 4).map(renderRow)}
                {!mine.length && (
                  <p className="empty">
                    Your submitted reports will appear here.
                  </p>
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
                <h2>{points} total points</h2>
                <p>
                  Earn the fixed baseline when your report is approved. The
                  first reporter receives a one-time 20% bonus when a different
                  student confirms the same issue.
                </p>
                <h3>Award history</h3>
                {mine
                  .filter((r) => r.issue)
                  .map((r) => {
                    const a = award(r, state.reports);
                    return (
                      <div className="ledger" key={r.id}>
                        <strong>{r.title}</strong>
                        <small>
                          +{a.base} baseline
                          {a.bonus
                            ? " · +" + a.bonus + " first reporter bonus"
                            : ""}
                        </small>
                      </div>
                    );
                  })}
                {!mine.some((r) => r.issue) && (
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
        ) : (
          <>
            <div className="page-head">
              <span className="eyebrow">
                {page === "Admin review"
                  ? "Local demo workspace"
                  : "Student logbook"}
              </span>
              <h1>{page}</h1>
            </div>
            <section className="panel">
              <div className="panel-head wrap">
                <div className="filters" aria-label="Report status">
                  {["All", "Pending", "Approved"].map((f) => (
                    <button
                      key={f}
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                {page === "Admin review" && (
                  <button
                    className="text-button"
                    onClick={() => setDialog("calendar")}
                  >
                    Semester calendar
                  </button>
                )}
                {page === "My reports" && (
                  <button className="primary compact" onClick={report}>
                    <Icon name="plus" /> Report a problem
                  </button>
                )}
              </div>
              {visible.map(renderRow)}
              {!visible.length && (
                <p className="empty">
                  No {filter === "All" ? "" : filter.toLowerCase()} reports to
                  show.
                </p>
              )}
            </section>
          </>
        )}
      </main>
      <footer>
        <span>
          <Art name="lighthouse" size={21} /> CCS-SUMMIT
        </span>
        <button
          className="text-button"
          onClick={() => navigate("Admin review")}
        >
          Admin demo <Icon name="arrow" />
        </button>
      </footer>
      {dialog === "calendar" && (
        <Modal title="Semester calendar" onClose={() => setDialog(null)}>
          <SemesterCalendar state={state} commit={commit} />
        </Modal>
      )}
      {dialog === "profile" && (
        <Modal title="Student profile" onClose={() => setDialog(null)}>
          <div className="modal-body">
            <span className="avatar">{initials}</span>
            <h3>{user?.name}</h3>
            <p>
              {user?.program} · Year {user?.year}
            </p>
            {state.semesters
              ?.filter((t) => t.winners?.some((w) => w.id === user?.id))
              .map((t) => (
                <div key={t.start} className="award-note">
                  <Art name="chest" size={28} />
                  <span>
                    <strong>Most Contributor Award</strong>
                    <small className="term-dates">{t.name}</small>
                  </span>
                </div>
              ))}
            <small>Local demo · This browser only</small>
            <div className="actions">
              <button className="primary" onClick={() => setDialog("signup")}>
                Create account
              </button>
              <button
                className="text-button"
                onClick={() => setDialog("login")}
              >
                Switch account
              </button>
            </div>
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await commit((s) => ({ ...s, active: null }));
                  navigate("Dashboard");
                  setDialog("login");
                } catch {
                  setError("Could not log out.");
                }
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
            state={state}
            commit={commit}
            switchMode={() =>
              setDialog(dialog === "signup" ? "login" : "signup")
            }
            done={() => navigate("Dashboard")}
          />
        </Modal>
      )}
      {dialog === "report" && user && (
        <Modal title="Report a problem" onClose={() => setDialog(null)}>
          <ReportForm
            author={user.id}
            commit={commit}
            done={(id) => {
              setSelected(id);
              setSent(true);
              setDialog("detail");
            }}
          />
        </Modal>
      )}
      {dialog === "detail" && target && (
        <Modal
          title={sent ? "Report received" : "Report details"}
          onClose={() => setDialog(null)}
        >
          <div className="modal-body">
            <div
              className={
                "sea " +
                (target.issue ? "rewarded" : sent ? "launched" : "drifting")
              }
            >
              <Art name={target.issue ? "chest" : "bottle"} size={60} />
              <span>
                {target.issue
                  ? "Treasure received"
                  : sent
                    ? "Bottle sent to sea"
                    : "Drifting · Pending review"}
              </span>
            </div>
            <h3>{target.title}</h3>
            <Pill approved={!!target.issue} />
            <p>{target.description}</p>
            <dl>
              <div>
                <dt>Location</dt>
                <dd>{target.location}</dd>
              </div>
              <div>
                <dt>Observed</dt>
                <dd>{new Date(target.observed).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Submitted</dt>
                <dd>{new Date(target.time).toLocaleString()}</dd>
              </div>
            </dl>
            {target.media && <Evidence file={target.media} />}
            {target.level !== undefined && (
              <div className="award-note">
                <Art name="coin" size={28} />
                {levels[target.level].name} Level · +
                {total(target, state.reports)} pts
              </div>
            )}
            {page === "Admin review" && !target.issue && (
              <ReviewForm
                report={target}
                reports={state.reports}
                commit={commit}
                done={() => setDialog(null)}
              />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
