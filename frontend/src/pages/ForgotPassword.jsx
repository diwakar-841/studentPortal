import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth.js";
import { forgotPassword } from "../api/auth.js";

export default function ForgotPassword() {
  const { status } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  if (status === "in") return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);

    try {
      setDone(await forgotPassword(email.trim()));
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
        {done.resetToken && (
          <p>
            Development shortcut:{" "}
            <Link to={`/reset-password?token=${encodeURIComponent(done.resetToken)}`}>
              reset the password now
            </Link>
          </p>
        )}
        <p>
          <Link to="/login">Back to log in</Link>
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} aria-busy={busy} aria-labelledby="forgot-title">
      <h1 id="forgot-title">Forgot your password?</h1>
      <p>Enter your email and we will send you a link to choose a new one.</p>
      <label>
        Email
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          placeholder="Email"
          required
        />
      </label>
      <button disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
      <p role="alert">{error}</p>
      <p>
        <Link to="/login">Back to log in</Link>
      </p>
    </form>
  );
}
