"use client";

import { useMemo, useState } from "react";
import {
  createSemester,
  finalizeEndedSemesters,
  mapFirebaseError,
} from "@/lib/repository";
import {
  computeStandings,
  findActiveSemester,
  findEndedUnarchivedSemesters,
  termBounds,
} from "@/lib/semesters";
import type {
  LeaderboardEntry,
  PointAwardDoc,
  SemesterDoc,
} from "@/lib/types";
import { Art } from "./HarborUI";

export function Leaderboard({
  semesters,
  awards,
  entries,
  currentUid,
  nowMs,
  isAdmin = false,
}: {
  semesters: SemesterDoc[];
  awards: PointAwardDoc[];
  entries: LeaderboardEntry[];
  currentUid: string | null;
  nowMs: number;
  isAdmin?: boolean;
}) {
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveMsg, setArchiveMsg] = useState("");

  const term = useMemo(
    () => findActiveSemester(semesters, nowMs),
    [semesters, nowMs],
  );
  const overall = semesters.length === 0;

  const rows = useMemo(() => {
    if (!term && !overall) return [];
    return computeStandings(awards, entries, term).slice(0, 5);
  }, [awards, entries, term, overall]);

  const priorMap = useMemo(() => {
    const startBound = term ? termBounds(term).start : 0;
    const latest = awards.reduce(
      (maxTime, award) =>
        award.updatedAtMs >= startBound && award.updatedAtMs <= nowMs
          ? Math.max(maxTime, award.updatedAtMs)
          : maxTime,
      0,
    );
    if (!latest) return new Map<string, number>();
    return new Map(
      computeStandings(awards, entries, term, latest).map((row) => [
        row.uid,
        row.points,
      ]),
    );
  }, [awards, entries, term, nowMs]);

  const archived = useMemo(
    () => semesters.filter((t) => Boolean(t.winners)).slice().reverse(),
    [semesters],
  );

  const pendingArchiveCount = useMemo(
    () => findEndedUnarchivedSemesters(semesters, nowMs).length,
    [semesters, nowMs],
  );

  async function handleArchiveEnded() {
    setArchiveBusy(true);
    setArchiveMsg("");
    try {
      const count = await finalizeEndedSemesters(semesters, awards, entries);
      setArchiveMsg(
        count > 0
          ? `Archived winners for ${count} ended semester${count === 1 ? "" : "s"}.`
          : "All ended semesters are already archived.",
      );
    } catch (err) {
      setArchiveMsg(mapFirebaseError(err));
    } finally {
      setArchiveBusy(false);
    }
  }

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
              const change = row.points - (priorMap.get(row.uid) ?? 0);
              const rank =
                rows.findIndex((other) => other.points === row.points) + 1;
              return (
                <li key={row.uid}>
                  <span className="rank-number">#{rank}</span>
                  <div className="row-copy">
                    <strong>
                      {row.name}
                      {row.uid === currentUid && <small> You</small>}
                    </strong>
                  </div>
                  <span className="rank-score">
                    {row.points} pts
                    {change !== 0 && (
                      <small
                        aria-label={`Last approval changed score by ${change}`}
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
          {rows.length === 0 && (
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

          {isAdmin && pendingArchiveCount > 0 && (
            <div className="honor">
              <p>
                {pendingArchiveCount} ended semester
                {pendingArchiveCount === 1 ? " is" : "s are"} ready to finalize.
              </p>
              <button
                type="button"
                className="primary compact"
                disabled={archiveBusy}
                onClick={handleArchiveEnded}
              >
                {archiveBusy ? "Finalizing…" : "Finalize Hall of Fame winners"}
              </button>
              {archiveMsg && <small role="status">{archiveMsg}</small>}
            </div>
          )}

          {archived.length > 0 ? (
            archived.map((t) => (
              <div className="honor" key={t.id}>
                <small>
                  {t.name} · Ended {t.end}
                </small>
                {t.winners?.length ? (
                  t.winners.map((w) => (
                    <p key={w.uid}>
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
  semesters,
  awards,
  entries,
  nowMs,
}: {
  semesters: SemesterDoc[];
  awards: PointAwardDoc[];
  entries: LeaderboardEntry[];
  nowMs: number;
}) {
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const pendingArchiveCount = useMemo(
    () => findEndedUnarchivedSemesters(semesters, nowMs).length,
    [semesters, nowMs],
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await createSemester({ name, start, end }, semesters);
      setName("");
      setStart("");
      setEnd("");
      setMessage("Semester saved to Firestore.");
    } catch (error) {
      setMessage(mapFirebaseError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive() {
    setBusy(true);
    setMessage("");
    try {
      const count = await finalizeEndedSemesters(semesters, awards, entries);
      setMessage(
        count > 0
          ? `Finalized winners for ${count} ended semester${count === 1 ? "" : "s"}.`
          : "No ended semesters needed archiving.",
      );
    } catch (error) {
      setMessage(mapFirebaseError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSave}>
      <p className="muted">
        Winners are calculated at midnight after the final day (Asia/Manila time).
        All students tied for first earn the Most Contributor Award badge.
      </p>

      {semesters.length > 0 && (
        <div className="semester-list">
          {semesters.map((t) => (
            <div key={t.id} className="semester-row">
              <div>
                <strong>{t.name}</strong>
                <small className="term-dates">
                  {t.start} – {t.end}
                </small>
              </div>
              {t.winners && (
                <span className="pill approved">
                  <i /> Archived
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {pendingArchiveCount > 0 && (
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={handleArchive}
        >
          Finalize {pendingArchiveCount} ended semester
          {pendingArchiveCount === 1 ? "" : "s"} now
        </button>
      )}

      <label>
        Semester name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. 1st Semester 2026"
          required
          maxLength={80}
          disabled={busy}
        />
      </label>

      <div className="form-pair">
        <label>
          First day
          <input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            required
            disabled={busy}
          />
        </label>
        <label>
          Final day
          <input
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            required
            disabled={busy}
          />
        </label>
      </div>

      <button className="primary" type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save semester"}
      </button>
      {message && <span role="status">{message}</span>}
    </form>
  );
}
