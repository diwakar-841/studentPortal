import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth.js";
import { passkeysAvailable } from "../api/auth.js";
import { explain } from "../api/webauthn.js";

const EXPIRED = "The sign-in step expired. Please log in again";

export default function Login() {
  const { status, login, completeMfa, completePasskey, passwordless } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const goTo = location.state?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [methods, setMethods] = useState([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (status === "in") return <Navigate to={goTo} replace />;

  const reset = () => {
    setChallenge(null);
    setMethods([]);
    setCode("");
  };

  const run = async (work) => {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (err) {
      if (err.message === EXPIRED) reset();
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await login(email, password);
      if (result.step === "mfa") {
        setChallenge(result.challengeToken);
        setMethods(result.methods ?? []);
      } else {
        navigate(goTo, { replace: true });
      }
    });
  };

  const submitCode = (event) => {
    event.preventDefault();
    run(async () => {
      await completeMfa(challenge, code.trim());
      navigate(goTo, { replace: true });
    });
  };

  const secondStepWithPasskey = () =>
    run(async () => {
      await completePasskey(challenge);
      navigate(goTo, { replace: true });
    });

  const signInWithPasskey = () =>
    run(async () => {
      await passwordless();
      navigate(goTo, { replace: true });
    });

  if (challenge) {
    const hasTotp = methods.includes("totp");
    const hasPasskey = methods.includes("passkey") && passkeysAvailable();

    return (
      <form onSubmit={submitCode}>
        <h1>Two-step verification</h1>

        {hasTotp && (
          <>
            <p>
              Enter the 6-digit code from your authenticator app, or one of your recovery codes.
            </p>
            <label>
              Verification code
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="text"
                autoComplete="one-time-code"
                autoFocus
              />
            </label>
            <button disabled={busy || code.trim() === ""}>Verify</button>
          </>
        )}

        {hasPasskey && (
          <button type="button" disabled={busy} onClick={secondStepWithPasskey}>
            {hasTotp ? "Use a passkey instead" : "Continue with your passkey"}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            reset();
            setError("");
          }}
        >
          Back
        </button>
        <p role="alert">{error}</p>
      </form>
    );
  }

  return (
    <form onSubmit={submitPassword} aria-busy={busy} aria-labelledby="login-title">
      <h1 id="login-title">Log in</h1>
      <p className="subtitle">Use the college email and password your admin gave you.</p>
      <label>
        Email
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          placeholder="Email"
          required
        />
      </label>
      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          placeholder="Password"
          required
        />
      </label>
      <button disabled={busy}>Log in</button>
      {passkeysAvailable() && (
        <button type="button" disabled={busy} onClick={signInWithPasskey}>
          Sign in with a passkey
        </button>
      )}
      <p role="alert">{error}</p>
      {/verify/i.test(error) && (
        <p>
          <Link to="/resend-verification">Send the verification email again</Link>
        </p>
      )}
      <p>
        <Link to="/forgot-password">Forgot your password?</Link>
      </p>
      <p className="hint">Accounts are created by your college admin.</p>
    </form>
  );
}
