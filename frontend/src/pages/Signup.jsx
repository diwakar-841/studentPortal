import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth.js";
import { newPasswordProblem } from "../auth/passwordRule.js";
import { register } from "../api/auth.js";
import { DEPARTMENTS } from "../departments.js";

export default function Signup() {
  const { status } = useAuth();
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    confirm: "",
    department: ""
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  if (status === "in") return <Navigate to="/" replace />;

  const change = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();

    const problem = newPasswordProblem(form.password, form.confirm);

    if (problem) {
      setError(problem);
      return;
    }

    setError("");
    setBusy(true);

    try {
      setDone(await register(form.name.trim(), form.email.trim(), form.password, form.department));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <section>
        <h1>Check your email</h1>
        <p role="status">{done.message}</p>
        {done.verificationToken && (
          <p>
            Development shortcut:{" "}
            <Link to={`/verify-email?token=${encodeURIComponent(done.verificationToken)}`}>
              verify this account now
            </Link>
          </p>
        )}
        <p>
          Did not get an email? <Link to="/resend-verification">Send it again</Link>
        </p>
        <p>
          <Link to="/login">Go to log in</Link>
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} aria-busy={busy} aria-labelledby="signup-title">
      <h1 id="signup-title">Create an account</h1>
      <p className="subtitle">It takes a minute. We will email you a link to confirm.</p>
      <label>
        Name
        <input
          value={form.name}
          onChange={change("name")}
          autoComplete="name"
          placeholder="Name"
          required
        />
      </label>
      <label>
        Email
        <input
          type="email"
          value={form.email}
          onChange={change("email")}
          autoComplete="email"
          placeholder="Email"
          required
        />
      </label>
      <label>
        Password
        <input
          type="password"
          value={form.password}
          onChange={change("password")}
          autoComplete="new-password"
          placeholder="Password"
          aria-describedby="password-help"
          required
        />
      </label>
      <p id="password-help" className="hint">
        8 to 72 characters.
      </p>
      <label>
        Confirm password
        <input
          type="password"
          value={form.confirm}
          onChange={change("confirm")}
          autoComplete="new-password"
          placeholder="Confirm password"
          required
        />
      </label>
      <label>
        Department (optional)
        <select value={form.department} onChange={change("department")}>
          <option value="">Not selected</option>
          {DEPARTMENTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <button disabled={busy}>{busy ? "Creating…" : "Sign up"}</button>
      <p role="alert">{error}</p>
      <p>
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </form>
  );
}
