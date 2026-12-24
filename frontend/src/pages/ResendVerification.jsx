import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth.js";
import { resendVerification } from "../api/auth.js";

export default function ResendVerification() {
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
      setDone(await resendVerification(email.trim()));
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
        <p>The new link works for 15 minutes. Older links stop working.</p>
        {done.verificationToken && (
          <p>
            Development shortcut:{" "}
            <Link to={`/verify-email?token=${encodeURIComponent(done.verificationToken)}`}>
              verify this account now
            </Link>
          </p>
        )}
        <p>
          <Link to="/verify-email">I have a code to paste</Link> · <Link to="/login">Log in</Link>
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} aria-busy={busy} aria-labelledby="resend-title">
      <h1 id="resend-title">Send the verification email again</h1>
      <p>Enter the email you signed up with.</p>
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
      <button disabled={busy}>{busy ? "Sending…" : "Send verification email"}</button>
      <p role="alert">{error}</p>
      <p>
        <Link to="/login">Back to log in</Link>
      </p>
    </form>
  );
}
