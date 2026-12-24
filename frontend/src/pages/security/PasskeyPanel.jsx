import { useEffect, useState } from "react";
import * as sec from "../../api/security.js";
import { supported, createPasskey, explain } from "../../api/webauthn.js";

export default function PasskeyPanel() {
  const [list, setList] = useState(null);
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    sec
      .passkeyList()
      .then((d) => setList(d.passkeys))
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
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      const { options } = await sec.passkeyRegisterOptions();
      const response = await createPasskey(options);
      await sec.passkeyRegisterVerify(response, name.trim() || undefined);
      setName("");
      await load();
    });

  const remove = (event) => {
    event.preventDefault();
    run(async () => {
      await sec.passkeyRemove(removing, password);
      setRemoving(null);
      setPassword("");
      await load();
    });
  };

  if (!supported()) return <p>This browser or address does not support passkeys.</p>;
  if (!list) return <p>{error || "Loading..."}</p>;

  return (
    <section>
      <h2>Passkeys</h2>
      <ul>
        {list.map((p) => (
          <li key={p.id}>
            {p.name ?? "Passkey"} - added {new Date(p.createdAt).toLocaleDateString()}
            {p.lastUsedAt && `, last used ${new Date(p.lastUsedAt).toLocaleDateString()}`}
            <button onClick={() => setRemoving(p.id)}>Remove</button>
          </li>
        ))}
        {list.length === 0 && <li>No passkeys yet.</li>}
      </ul>

      {removing && (
        <form onSubmit={remove}>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            autoComplete="current-password"
          />
          <button disabled={busy || !password}>Remove passkey</button>
          <button
            type="button"
            onClick={() => {
              setRemoving(null);
              setPassword("");
            }}
          >
            Cancel
          </button>
        </form>
      )}

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name (e.g. My phone)"
        maxLength={60}
      />
      <button disabled={busy} onClick={add}>
        Add a passkey
      </button>
      <p role="alert">{error}</p>
    </section>
  );
}
