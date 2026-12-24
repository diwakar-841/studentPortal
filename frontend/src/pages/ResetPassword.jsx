import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { newPasswordProblem } from "../auth/passwordRule.js";
import { resetPassword } from "../api/auth.js";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <section>
        <h1>Choose a new password</h1>
        <p role="alert">This link is missing its token.</p>
        <p>
          <Link to="/forgot-password">Request a new link</Link>
        </p>
      </section>
    );
  }

  if (done) {
    return (
      <section>
        <h1>Password changed</h1>
        <p role="status">Your password was changed. Please log in with the new one.</p>
        <p>
          <Link to="/login">Log in</Link>
        </p>
      </section>
    );
  }

  const submit = async (event) => {
    event.preventDefault();

    const problem = newPasswordProblem(password, confirm);

    if (problem) {
      setError(problem);
      return;
    }

    setError("");
    setBusy(true);

    try {
      await resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} aria-busy={busy} aria-labelledby="reset-title">
      <h1 id="reset-title">Choose a new password</h1>
      <label>
        New password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="New password"
          required
        />
      </label>
      <label>
        Confirm new password
        <input
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          placeholder="Confirm new password"
          required
        />
      </label>
      <button disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
      <p role="alert">{error}</p>
    </form>
  );
}
