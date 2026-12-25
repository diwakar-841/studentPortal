import { useState } from "react";
import { mustChangePassword } from "../api/client.js";
import { useAuth } from "../auth/useAuth.js";
import { newPasswordProblem } from "../auth/passwordRule.js";
import {
  changePassword,
  getProfile,
  listSessions,
  logoutEverywhere,
  revokeSession,
  saveDepartment
} from "../api/account.js";
import { DEPARTMENTS } from "../departments.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import Loading from "../components/Loading.jsx";

const deviceIcon = (agent) => (/Android|iPhone|Mobile/.test(agent ?? "") ? "📱" : "💻");

const describeDevice = (agent) => {
  if (!agent) return "Unknown device";

  const browser = ["Edg", "Chrome", "Firefox", "Safari"].find((name) => agent.includes(name));
  const system = ["Windows", "Android", "iPhone", "Mac OS", "Linux"].find((name) =>
    agent.includes(name)
  );

  return [browser, system].filter(Boolean).join(" on ") || "Unknown device";
};

const ROLE_LABELS = { admin: "Admin", teacher: "Teacher", user: "Student" };

export default function Account() {
  const { logout } = useAuth();
  const locked = mustChangePassword();
  const sessions = useAsync((signal) => listSessions(signal), []);
  const profile = useAsync((signal) => getProfile(signal), []);
  const [department, setDepartment] = useState(null);
  const [departmentNote, setDepartmentNote] = useState("");

  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sessionError, setSessionError] = useState("");

  const change = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();

    const problem = newPasswordProblem(form.next, form.confirm);

    if (problem) {
      setError(problem);
      return;
    }

    setError("");
    setBusy(true);

    try {
      await changePassword(form.current, form.next);
      window.alert("Your password was changed. Please log in again.");
      await logout();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const currentDepartment = department ?? profile.data?.user?.department ?? "";

  const submitDepartment = async (event) => {
    event.preventDefault();
    setDepartmentNote("");

    try {
      await saveDepartment(currentDepartment);
      setDepartmentNote("Department saved.");
    } catch (err) {
      setDepartmentNote(err.message);
    }
  };

  const revoke = async (session) => {
    setSessionError("");

    try {
      await revokeSession(session._id);
      sessions.reload();
    } catch (err) {
      setSessionError(err.message);
    }
  };

  const everywhere = async () => {
    if (!window.confirm("Log out on every device, including this one?")) return;

    try {
      await logoutEverywhere();
      await logout();
    } catch (err) {
      setSessionError(err.message);
    }
  };

  return (
    <>
      <PageHeader
        title="Account"
        subtitle="Change your password and see where you are logged in."
        back={{ to: "/", label: "Back" }}
      />

      {profile.status === "ready" && profile.data?.user && (
        <section className="profile" aria-label="Your profile">
          <span className="avatar" aria-hidden="true">
            {(profile.data.user.name?.trim()[0] ?? "?").toUpperCase()}
          </span>
          <div className="session-info">
            <strong>{profile.data.user.name || "No name set"}</strong>
            <small>{profile.data.user.email}</small>
          </div>
          <span className="pill">{ROLE_LABELS[profile.data.user.role] ?? "Student"}</span>
        </section>
      )}

      {locked && (
        <p role="status">You are using a temporary password. Choose your own to continue.</p>
      )}

      {!locked && profile.status === "ready" && (
        <form onSubmit={submitDepartment} aria-labelledby="department-title">
          <h2 id="department-title">Your department</h2>
          <label>
            Department
            <select value={currentDepartment} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">Not selected</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">Department announcements reach you through this setting.</p>
          <button>Save department</button>
          <p role="status">{departmentNote}</p>
        </form>
      )}

      <form onSubmit={submit} aria-busy={busy} aria-labelledby="password-title">
        <h2 id="password-title">Change password</h2>
        <label>
          Current password
          <input
            type="password"
            value={form.current}
            onChange={change("current")}
            autoComplete="current-password"
            required
          />
        </label>
        <label>
          New password
          <input
            type="password"
            value={form.next}
            onChange={change("next")}
            autoComplete="new-password"
            aria-describedby="new-password-help"
            required
          />
        </label>
        <p id="new-password-help" className="hint">
          8 to 72 characters. You will be logged out afterwards.
        </p>
        <label>
          Confirm new password
          <input
            type="password"
            value={form.confirm}
            onChange={change("confirm")}
            autoComplete="new-password"
            required
          />
        </label>
        <button disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
        <p role="alert">{error}</p>
      </form>

      {!locked && (
        <section aria-labelledby="sessions-title">
          <h2 id="sessions-title">Where you are logged in</h2>

          {sessions.status === "loading" && <Loading />}

          {sessions.status === "error" && (
            <p role="alert">
              {sessions.error.message} <button onClick={sessions.reload}>Try again</button>
            </p>
          )}

          {sessions.status === "ready" && (
            <ul className="session-list">
              {sessions.data.sessions.map((s) => (
                <li key={s._id} className="session">
                  <span className="icon" aria-hidden="true">
                    {deviceIcon(s.userAgent)}
                  </span>
                  <div className="session-info">
                    <strong>
                      {describeDevice(s.userAgent)}
                      {s.isCurrent && <span className="pill good"> This device</span>}
                    </strong>
                    <small>
                      {s.ip ? `${s.ip} · ` : ""}last used {new Date(s.lastUsedAt).toLocaleString()}
                    </small>
                  </div>
                  {!s.isCurrent && <button onClick={() => revoke(s)}>Log out this device</button>}
                </li>
              ))}
            </ul>
          )}

          <button type="button" onClick={everywhere}>
            Log out everywhere
          </button>
          <p role="alert">{sessionError}</p>
        </section>
      )}
    </>
  );
}
