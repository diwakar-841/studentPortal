import { useEffect, useState } from "react";
import QRCode from "qrcode";
import * as sec from "../../api/security.js";

export default function MfaPanel() {
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [saved, setSaved] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    sec
      .mfaStatus()
      .then(setStatus)
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  const run = async (work) => {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const data = await sec.mfaSetup();
      const qr = await QRCode.toDataURL(data.otpauthUrl, { margin: 1, width: 220 });
      setSetup({ ...data, qr });
    });

  const confirm = (event) => {
    event.preventDefault();
    run(async () => {
      const data = await sec.mfaConfirm(code.trim());
      setCodes(data.recoveryCodes);
      setSaved(false);
      setSetup(null);
      setCode("");
      await load();
    });
  };

  const sensitive = (event) => {
    event.preventDefault();
    run(async () => {
      if (mode === "disable") {
        await sec.mfaDisable(password, code.trim());
      } else {
        const data = await sec.mfaNewCodes(password, code.trim());
        setCodes(data.recoveryCodes);
        setSaved(false);
      }
      setMode(null);
      setPassword("");
      setCode("");
      await load();
    });
  };

  const download = () => {
    const blob = new Blob([codes.join("\n") + "\n"], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  if (!status) return <p>{error || "Loading..."}</p>;

  if (codes) {
    return (
      <section>
        <h2>Save your recovery codes</h2>
        <p>Each code works once if you lose your phone. They are shown only now.</p>
        <pre>{codes.join("\n")}</pre>
        <button onClick={() => navigator.clipboard.writeText(codes.join("\n"))}>Copy</button>
        <button onClick={download}>Download</button>
        <label>
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I
          saved these codes
        </label>
        <button disabled={!saved} onClick={() => setCodes(null)}>
          Done
        </button>
      </section>
    );
  }

  if (setup) {
    return (
      <form onSubmit={confirm}>
        <h2>Scan with your authenticator app</h2>
        <img src={setup.qr} alt="QR code for your authenticator app" width="220" height="220" />
        <p>
          Can't scan? Type this key into the app: <code>{setup.secret}</code>
        </p>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
        />
        <button disabled={busy || !code.trim()}>Turn on</button>
        <button
          type="button"
          onClick={() => {
            setSetup(null);
            setCode("");
          }}
        >
          Cancel
        </button>
        <p role="alert">{error}</p>
      </form>
    );
  }

  return (
    <section>
      <h2>Authenticator app</h2>
      {status.enabled ? (
        <>
          <p>On. Recovery codes left: {status.recoveryCodesLeft}</p>
          {mode ? (
            <form onSubmit={sensitive}>
              <p>
                {mode === "disable" ? "Turn off two-step verification" : "Make new recovery codes"}:
                confirm it is you.
              </p>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                autoComplete="current-password"
              />
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code or recovery code"
                autoComplete="one-time-code"
              />
              <button disabled={busy || !password || !code.trim()}>Confirm</button>
              <button
                type="button"
                onClick={() => {
                  setMode(null);
                  setPassword("");
                  setCode("");
                  setError("");
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <>
              <button onClick={() => setMode("newcodes")}>New recovery codes</button>
              <button onClick={() => setMode("disable")}>Turn off</button>
            </>
          )}
        </>
      ) : (
        <>
          <p>Off. Adds a code from your phone to every login.</p>
          <button disabled={busy} onClick={start}>
            Turn on
          </button>
        </>
      )}
      <p role="alert">{error}</p>
    </section>
  );
}
