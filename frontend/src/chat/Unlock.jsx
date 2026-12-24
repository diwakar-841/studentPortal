import { useEffect, useState } from "react";
import { hasBackup } from "./keySetup.js";
import { useKeyring } from "./useKeyring.js";

const MESSAGES = {
  PASSPHRASE_TOO_SHORT: "Use at least 12 characters.",
  BACKUP_DECRYPTION_FAILED: "Wrong passphrase."
};

export default function Unlock() {
  const { unlock } = useKeyring();
  const [mode, setMode] = useState("checking");
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    hasBackup()
      .then((found) => {
        if (!cancelled) setMode(found ? "unlock" : "create");
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e.message);
        setMode("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setError("");

    if (mode === "create" && passphrase !== confirm) {
      setError("The two passphrases do not match.");
      return;
    }

    setBusy(true);
    try {
      await unlock(passphrase);
    } catch (e) {
      setError(MESSAGES[e.message] ?? e.message);
    } finally {
      setBusy(false);
    }
  };

  if (mode === "checking") return <p role="status">Checking your encryption setup…</p>;

  if (mode === "error") {
    return <p role="alert">Could not load encryption setup: {error}</p>;
  }

  const creating = mode === "create";

  return (
    <form onSubmit={submit} aria-busy={busy} aria-labelledby="unlock-title">
      <h1 id="unlock-title">{creating ? "Set up encrypted chat" : "Unlock encrypted chat"}</h1>

      {creating && (
        <p id="passphrase-help">
          Choose a passphrase of at least 12 characters. It locks your secret key.{" "}
          <strong>Nobody can recover it for you</strong>, and without it your old messages cannot be
          read on a new device.
        </p>
      )}

      <label>
        Passphrase
        <input
          type="password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          autoComplete={creating ? "new-password" : "current-password"}
          aria-describedby={creating ? "passphrase-help" : undefined}
          aria-invalid={error ? "true" : undefined}
          autoFocus
          required
        />
      </label>

      {creating && (
        <label>
          Repeat passphrase
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
        </label>
      )}

      {error && <p role="alert">{error}</p>}

      <button disabled={busy}>{busy ? "Working…" : creating ? "Create keys" : "Unlock"}</button>
    </form>
  );
}
