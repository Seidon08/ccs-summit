"use client";
import { useState } from "react";
import { day, guest, levels, passwordProof } from "@/lib/harbor-demo";
import type { Harbor, Report } from "@/lib/harbor-demo";
import { Evidence } from "./HarborUI";

export type Commit = (change: (s: Harbor) => Harbor) => Promise<void>;
function value(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}
function localNow() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function ReportForm({
  author,
  commit,
  done,
}: {
  author: string;
  commit: Commit;
  done: (id: string) => void;
}) {
  const [file, setFile] = useState<File>();
  const [observedDefault] = useState(localNow);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        setError("");
        setBusy(true);
        try {
          if (!file || !/^(image|video)\//.test(file.type))
            throw Error("Choose a photo or video.");
          const title = value(data, "title"),
            location = value(data, "location"),
            description = value(data, "description");
          if (!title || !location || !description)
            throw Error("Add a title, location, and description.");
          const report: Report = {
            id: crypto.randomUUID(),
            author,
            title,
            location,
            description,
            time: Date.now(),
            observed: value(data, "observed"),
            media: file,
            icon: "bottle",
          };
          await commit((s) => ({ ...s, reports: [report, ...s.reports] }));
          done(report.id);
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Could not save report.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Problem title
        <input
          name="title"
          placeholder="e.g. Leaking faucet"
          required
          maxLength={100}
        />
      </label>
      <div className="form-pair">
        <label>
          Campus location
          <input
            name="location"
            placeholder="Building, room or area"
            required
            list="campus-locations"
          />
        </label>
        <datalist id="campus-locations">
          {[
            "Science Building",
            "Main Building",
            "Room 204",
            "Campus Library",
          ].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </datalist>
        <label>
          When observed
          <input
            type="datetime-local"
            name="observed"
            required
            defaultValue={observedDefault}
          />
        </label>
      </div>
      <label>
        Description
        <textarea
          name="description"
          rows={3}
          required
          placeholder="What happened, and who is affected?"
        />
      </label>
      <label>
        Photo or video
        <input
          type="file"
          accept="image/*,video/*"
          required
          onChange={(e) => setFile(e.target.files?.[0])}
        />
      </label>
      {file && <Evidence file={file} />}
      <small>Evidence stays in this browser for the demo.</small>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? "Sending…" : "Send report"}
      </button>
    </form>
  );
}
export function AccountForm({
  signup,
  state,
  commit,
  done,
  switchMode,
}: {
  signup: boolean;
  state: Harbor;
  commit: Commit;
  done: () => void;
  switchMode: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          const id = value(data, "id"),
            password = String(data.get("password"));
          if (!id) throw Error("Enter a student ID.");
          if (signup) {
            const name = value(data, "name"),
              program = value(data, "program"),
              year = value(data, "year");
            if (!name || !program) throw Error("Enter your name and program.");
            const salt = crypto.randomUUID(),
              proof = await passwordProof(password, salt);
            await commit((s) => {
              if (s.students.some((u) => u.id === id))
                throw Error("That student ID already has a local account.");
              return {
                ...s,
                active: id,
                students: [
                  ...s.students,
                  { id, name, program, year, salt, proof },
                ],
              };
            });
          } else {
            const user = state.students.find((u) => u.id === id);
            if (
              !user?.salt ||
              (await passwordProof(password, user.salt)) !== user.proof
            )
              throw Error(
                "Student ID or password did not match a local account.",
              );
            await commit((s) => ({ ...s, active: id }));
          }
          done();
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Could not open account.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="muted">
        Demo accounts are saved on this device. Use a demo password.
      </p>
      {signup && (
        <label>
          Name
          <input name="name" required autoComplete="name" />
        </label>
      )}
      <label>
        Student ID
        <input name="id" required autoComplete="username" />
      </label>
      {signup && (
        <div className="form-pair">
          <label>
            Course / program
            <input name="program" required />
          </label>
          <label>
            Year level
            <select name="year">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <label>
        Password
        <input
          name="password"
          type="password"
          required
          autoComplete={signup ? "new-password" : "current-password"}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary">
        {signup ? "Create account" : "Log in"}
      </button>
      <button type="button" className="text-button" onClick={switchMode}>
        {signup
          ? "Already registered? Log in"
          : "New student? Create an account"}
      </button>
      <button
        type="button"
        className="text-button"
        onClick={async () => {
          try {
            await commit((s) => ({ ...s, active: guest }));
            done();
          } catch {
            setError("Could not open demo.");
          }
        }}
      >
        Explore as demo student
      </button>
    </form>
  );
}
export function ReviewForm({
  report,
  reports,
  commit,
  done,
}: {
  report: Report;
  reports: Report[];
  commit: Commit;
  done: () => void;
}) {
  const [match, setMatch] = useState("");
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reject, setReject] = useState(false);
  const issues = reports.filter(
    (r, i) => r.issue && reports.findIndex((a) => a.issue === r.issue) === i,
  );
  const existing = issues.find((r) => r.issue === match);
  const [cutoff] = useState(() => Date.now() - 30 * day);
  const recent = new Set(
    reports
      .filter(
        (r) =>
          r.issue &&
          r.time >= cutoff &&
          r.location.trim().toLowerCase() ===
            report.location.trim().toLowerCase(),
      )
      .map((r) => r.issue),
  );
  async function review(invalid: boolean) {
    setBusy(true);
    try {
      await commit((s) => {
        const current = s.reports.find((r) => r.id === report.id);
        if (!current || current.issue)
          throw Error("This report was already reviewed.");
        return {
          ...s,
          reports: invalid
            ? s.reports.filter((r) => r.id !== report.id)
            : s.reports.map((r) =>
                r.id === report.id
                  ? {
                      ...r,
                      issue: match || r.id,
                      approvedAt: Date.now(),
                      level: existing?.level ?? level,
                    }
                  : r,
              ),
        };
      });
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save review.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="review-form">
      <small>
        {recent.size} distinct validated issues at this location in the past 30
        days
      </small>
      <label>
        Link to issue
        <select value={match} onChange={(e) => setMatch(e.target.value)}>
          <option value="">New issue</option>
          {issues.map((r) => (
            <option key={r.issue} value={r.issue}>
              {r.title} · {r.location}
            </option>
          ))}
        </select>
      </label>
      {match && (
        <small>
          {
            new Set(
              reports.filter((r) => r.issue === match).map((r) => r.author),
            ).size
          }{" "}
          distinct students with validated reports for this issue
        </small>
      )}
      <label>
        Intensity
        <select
          disabled={!!existing}
          value={existing?.level ?? level}
          onChange={(e) => setLevel(Number(e.target.value))}
        >
          {levels.map((l, i) => (
            <option key={l.name} value={i}>
              {l.name} · {l.severity} · {l.points} pts
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      {reject ? (
        <>
          <p>Delete this local report and its evidence for zero points?</p>
          <button
            className="danger"
            disabled={busy}
            onClick={() => review(true)}
          >
            Delete report
          </button>
          <button className="text-button" onClick={() => setReject(false)}>
            Cancel
          </button>
        </>
      ) : (
        <div className="actions">
          <button
            className="primary"
            disabled={busy}
            onClick={() => review(false)}
          >
            Approve report
          </button>
          <button className="text-button" onClick={() => setReject(true)}>
            Reject report
          </button>
        </div>
      )}
    </div>
  );
}
