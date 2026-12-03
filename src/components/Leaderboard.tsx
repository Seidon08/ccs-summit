"use client";
import { useState } from "react";
import type { Harbor } from "@/lib/harbor-demo";
import {
  approvalTime,
  scheduleSemester,
  standings,
  termBounds,
} from "@/lib/harbor-demo";
import { Art } from "./HarborUI";
import type { Commit } from "./HarborForms";

export function Leaderboard({ state, now }: { state: Harbor; now: number }) {
  const terms = state.semesters ?? [];
  const term = terms.find(
    (t) => termBounds(t).start <= now && now < termBounds(t).end,
  );
  const overall = !terms.length;
  const rows = term || overall ? standings(state, term).slice(0, 5) : [];
  const latest = state.reports.reduce(
    (time, r) =>
      r.issue &&
      approvalTime(r) >= (term ? termBounds(term).start : 0) &&
      approvalTime(r) <= now
        ? Math.max(time, approvalTime(r))
        : time,
    0,
  );
  const prior = new Map(
    standings(state, term, latest).map((row) => [row.id, row.points]),
  );
  const archived = terms.filter((t) => t.winners).reverse();
  return (
    <>
      <div className="page-head">
        <span className="eyebrow">Campus contributors</span>
        <h1>Leaderboard</h1>
      </div>
      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-head">
            <div className="section-title">
              <span className="marker" />
              <h2>Top 5 contributors</h2>
            </div>
            <span className="pill approved">
              <i />
              Live
            </span>
          </div>
          <p className="rank-context">
            {term?.name ??
              (overall
                ? "All-time points · Semester calendar pending"
                : "Between semesters")}
          </p>
          <ol
            className="ranking"
            aria-live="polite"
            aria-label="Top five contributors"
          >
            {rows.map((row, i) => {
              const change = row.points - (prior.get(row.id) ?? 0);
              const rank =
                rows.findIndex((other) => other.points === row.points) + 1;
              return (
                <li key={row.id}>
                  <span className="rank-number">#{rank}</span>
                  <div className="row-copy">
                    <strong>
                      {row.name}
                      {row.id === state.active && <small> You</small>}
                    </strong>
                  </div>
                  <span className="rank-score">
                    {row.points} pts
                    {change !== 0 && (
                      <small
                        aria-label={"Last approval changed score by " + change}
                      >
                        {change > 0 ? "+" : ""}
                        {change}
                      </small>
                    )}
                  </span>
                  {i === 0 && <Art name="coin" size={25} />}
                </li>
              );
            })}
          </ol>
          {!rows.length && (
            <p className="empty">
              {term || overall
                ? "Approved reports will place contributors here."
                : "The next leaderboard opens when a scheduled semester starts."}
            </p>
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Hall of Fame</h2>
            <Art name="chest" size={35} />
          </div>
          {archived.length ? (
            archived.map((t) => (
              <div className="honor" key={t.start}>
                <small>
                  {t.name} · Ended {t.end}
                </small>
                {t.winners?.length ? (
                  t.winners.map((w) => (
                    <p key={w.id}>
                      <strong>{w.name}</strong> · {w.points} pts
                    </p>
                  ))
                ) : (
                  <p>No points awarded.</p>
                )}
              </div>
            ))
          ) : (
            <p className="empty">
              Semester winners appear here after the final day of each semester.
            </p>
          )}
        </section>
      </div>
    </>
  );
}

export function SemesterCalendar({
  state,
  commit,
}: {
  state: Harbor;
  commit: Commit;
}) {
  const [message, setMessage] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          data = new FormData(form);
        const term = {
          name: String(data.get("name")).trim(),
          start: String(data.get("start")),
          end: String(data.get("end")),
        };
        try {
          await commit((s) => scheduleSemester(s, term));
          form.reset();
          setMessage("Semester saved.");
        } catch (error) {
          setMessage(
            error instanceof Error ? error.message : "Could not save semester.",
          );
        }
      }}
    >
      <p className="muted">
        Winners are recorded at midnight after the final day, Manila time. All
        students tied for first earn the badge.
      </p>
      {(state.semesters ?? []).map((t) => (
        <div key={t.start}>
          <strong>{t.name}</strong>
          <small className="term-dates">
            {t.start} – {t.end}
          </small>
        </div>
      ))}
      <label>
        Semester name
        <input name="name" required maxLength={80} />
      </label>
      <div className="form-pair">
        <label>
          First day
          <input type="date" name="start" required />
        </label>
        <label>
          Final day
          <input type="date" name="end" required />
        </label>
      </div>
      <button className="primary">Save semester</button>
      <span role="status">{message}</span>
    </form>
  );
}
