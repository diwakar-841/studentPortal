import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { verifyEmail } from "../api/auth.js";

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const linkToken = params.get("token") ?? "";
  const [pasted, setPasted] = useState("");
  const [state, setState] = useState({ status: "ready", message: "" });

  const token = linkToken || pasted.trim();

  const verify = async (event) => {
    event?.preventDefault();

    if (!token) return;

    setState({ status: "working", message: "" });

    try {
      const result = await verifyEmail(token);
      setState({ status: "done", message: result.message });
    } catch (err) {
      setState({ status: "error", message: err.message });
    }
  };

  if (state.status === "done") {
    return (
      <section>
        <h1>Email verified</h1>
        <p role="status">{state.message}</p>
        <p>
          <Link to="/login">Log in</Link>
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={verify} aria-busy={state.status === "working"} aria-labelledby="verify-title">
      <h1 id="verify-title">Verify your email</h1>

      {linkToken ? (
        <p>Press the button to confirm your email address.</p>
      ) : (
        <>
          <p>
            Open the link in your verification email. If the link does not work, paste the code from
            it here.
          </p>
          <label>
            Verification code
            <input
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </>
      )}

      <button disabled={!token || state.status === "working"}>
        {state.status === "working" ? "Verifying…" : "Verify my email"}
      </button>

      {state.status === "error" && <p role="alert">{state.message}</p>}

      <p>
        Link expired or missing? <Link to="/resend-verification">Send a new one</Link>
      </p>
    </form>
  );
}
