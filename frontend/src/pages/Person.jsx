import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { openConversation } from "../api/chat.js";
import { getPerson } from "../api/people.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import Loading from "../components/Loading.jsx";

const ROLE_LABELS = { admin: "Admin", teacher: "Teacher", user: "Student" };

export default function Person() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { status, data, error, reload } = useAsync((signal) => getPerson(id, signal), [id]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const message = async () => {
    setBusy(true);
    setProblem("");

    try {
      const { conversation } = await openConversation(id);
      navigate(`/chat/${conversation.id}`);
    } catch (e) {
      setProblem(e.message);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Profile" back={{ to: "/chat", label: "Back" }} />

      {status === "loading" && <Loading label="Loading profile…" />}

      {status === "error" && (
        <div role="alert">
          <p>{error.message}</p>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {status === "ready" && (
        <section className="profile" aria-label={`Profile of ${data.person.name}`}>
          <span className="avatar" aria-hidden="true">
            {(data.person.name?.trim()[0] ?? "?").toUpperCase()}
          </span>
          <div className="session-info">
            <strong>{data.person.name}</strong>
            <small>{data.person.email}</small>
            {data.person.department && <small>Department: {data.person.department}</small>}
          </div>
          <span className="pill">{ROLE_LABELS[data.person.role] ?? "Student"}</span>
        </section>
      )}

      {status === "ready" && data.canMessage && (
        <p>
          <button type="button" disabled={busy} onClick={message}>
            {busy ? "Opening…" : `Message ${data.person.name}`}
          </button>
        </p>
      )}

      {status === "ready" && data.isMe && <p className="hint">This is your profile.</p>}
      {problem && <p role="alert">{problem}</p>}
    </>
  );
}
