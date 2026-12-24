import { useState } from "react";
import { Link } from "react-router-dom";
import { rotateKeys, saveBackup } from "./rotate.js";
import Unlock from "./Unlock.jsx";
import { useKeyring } from "./useKeyring.js";

const MESSAGES = {
  PASSPHRASE_TOO_SHORT: "Use at least 12 characters.",
  BACKUP_DECRYPTION_FAILED: "That is not your current backup passphrase.",
  "Incorrect password": "Your account password is wrong.",
  "A key is already published for this account":
    "Your key was changed elsewhere. Lock and unlock, then try again."
};

export default function RotateKeys() {
  const { unlocked } = useKeyring();
  return unlocked ? <RotateForm /> : <Unlock />;
}

function RotateForm() {
  const { ring, replaceRing } = useKeyring();
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setPhase("working");

    let next;
    try {
      next = await rotateKeys({ ring, password, passphrase });
    } catch (e) {
      setError(MESSAGES[e.message] ?? e.message);
      setPhase("idle");
      return;
    }

    replaceRing(next);
    setPassword("");

    try {
      await saveBackup(next, passphrase);
      setPassphrase("");
      setPhase("done");
    } catch (e) {
      setError(e.message);
      setPhase("unsaved");
    }
  };

  const retry = async () => {
    setError("");
    try {
      await saveBackup(ring, passphrase);
      setPassphrase("");
      setPhase("done");
    } catch (e) {
      setError(e.message);
    }
  };

  if (phase === "done") {
    return (
      <div>
        <h1>Key rotated</h1>
        <p>
          New messages use your new key. Old messages still open. People you chat with will see a
          "security key changed" notice and should compare the new number with you.
        </p>
        <Link to="/chat">Back to chat</Link>
      </div>
    );
  }

  if (phase === "unsaved") {
    return (
      <div role="alert">
        <h1>Your new key is NOT backed up yet</h1>
        <p>
          Do not close or reload this tab. If you do, the new secret key is lost and messages sent
          to you will be unreadable.
        </p>
        {error && <p>{error}</p>}
        <button onClick={retry}>Retry saving backup</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <h1>Rotate encryption key</h1>
      <p>
        Keys on this device: {Object.keys(ring.keys).length}. Old keys are kept so your history
        still opens.
      </p>
      <label>
        Account password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </label>
      <label>
        Backup passphrase
        <input
          type="password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          autoComplete="off"
          required
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={phase === "working"}>
        {phase === "working" ? "Rotating…" : "Rotate key"}
      </button>
      <Link to="/chat"> Cancel</Link>
    </form>
  );
}
