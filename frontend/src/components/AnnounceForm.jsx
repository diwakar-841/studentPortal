import { useState } from "react";
import { announce } from "../api/notifications.js";
import { DEPARTMENTS } from "../departments.js";

export default function AnnounceForm() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ kind: "", text: "" });

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage({ kind: "", text: "" });

    try {
      const result = await announce(title.trim(), body.trim(), audience);
      setMessage({ kind: "ok", text: `Sent to ${result.sent} people.` });
      setTitle("");
      setBody("");
    } catch (err) {
      setMessage({ kind: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} aria-busy={busy} aria-labelledby="announce-title">
      <h2 id="announce-title">Send an announcement</h2>
      <label>
        Send to
        <select value={audience} onChange={(e) => setAudience(e.target.value)}>
          <option value="all">Whole college</option>
          {DEPARTMENTS.map((d) => (
            <option key={d} value={d}>
              {d} only
            </option>
          ))}
        </select>
      </label>
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
      </label>
      <label>
        Message (optional)
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} />
      </label>
      <button disabled={busy}>{busy ? "Sending…" : "Send announcement"}</button>
      <p role={message.kind === "error" ? "alert" : "status"}>{message.text}</p>
    </form>
  );
}
