import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listMessages, markRead } from "../api/chat.js";
import { connectSocket, getSocket } from "../realtime/socket.js";
import { openMessage } from "../crypto/chat.js";
import { acceptKey } from "../crypto/keySafety.js";
import { createPinStore } from "../crypto/pinStore.js";
import { tickFor, tickLabel, toView } from "./chatState.js";
import { dayKey, dayLabel, initialOf } from "./format.js";
import { inspectPeer } from "./peer.js";
import { sendEncrypted } from "./send.js";
import { useKeyring } from "./useKeyring.js";

const ROLE_LABELS = { admin: "Admin", teacher: "Teacher", user: "Student" };

const PROBLEMS = {
  MISSING_SECRET_KEY: "Encrypted with a key that is not on this device",
  UNKNOWN_PEER_KEY: "Sender key unknown",
  DECRYPTION_FAILED: "Could not decrypt this message"
};

const SEND_ERRORS = {
  STALE_SENDER_KEY: "Your key changed on another device. Lock and unlock again.",
  STALE_RECIPIENT_KEY: "Their key just changed. Try again.",
  TIMEOUT: "No answer from the server."
};

const HINTS = {
  checking: "Checking the security key…",
  changed: "Sending is turned off until you confirm the new security number.",
  error: "Sending is turned off because the security key could not be checked."
};

const timeOf = (iso) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

export default function Thread({ conversation, messages, nextCursor, dispatch, myId, onSent }) {
  const { ring, directory } = useKeyring();
  const peer = conversation.other;
  const conversationId = conversation.id;

  const [text, setText] = useState("");
  const [trust, setTrust] = useState({ state: "checking" });
  const [peerVersion, setPeerVersion] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const store = useMemo(() => createPinStore(myId), [myId]);
  const logRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    inspectPeer({ peerId: peer.id, ring, store }).then((result) => {
      if (!cancelled) setTrust(result);
    });

    return () => {
      cancelled = true;
    };
  }, [peer.id, ring, store, peerVersion]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;

    const onChanged = ({ userId }) => {
      if (String(userId) === String(peer.id)) setPeerVersion((n) => n + 1);
    };

    socket.on("key:changed", onChanged);
    return () => socket.off("key:changed", onChanged);
  }, [peer.id]);

  const loadPage = useCallback(
    async (before) => {
      const data = await listMessages(conversationId, { before });
      const views = await Promise.all(
        data.messages.map(async (payload) =>
          toView(payload, myId, await openMessage(payload, myId, ring, directory))
        )
      );
      dispatch({ type: "history", conversationId, views, nextCursor: data.nextCursor });
    },
    [conversationId, myId, ring, directory, dispatch]
  );

  useEffect(() => {
    if (nextCursor === undefined) loadPage().catch(() => {});
  }, [nextCursor, loadPage]);

  const lastIncoming = messages.filter((m) => !m.mine).at(-1)?.id;
  useEffect(() => {
    if (lastIncoming) markRead(conversationId).catch(() => {});
  }, [lastIncoming, conversationId]);

  const newest = messages.at(-1);
  const newestKey = newest ? (newest.clientId ?? newest.id) : null;
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [newestKey]);

  const loadOlder = async () => {
    setOlderFailed(false);
    setLoadingOlder(true);
    try {
      await loadPage(nextCursor);
    } catch {
      setOlderFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  };

  const send = async (event) => {
    event.preventDefault();
    const body = text.trim();
    if (!body || trust.state !== "ok") return;

    setText("");
    const clientId = crypto.randomUUID();

    dispatch({
      type: "message",
      conversationId,
      view: {
        clientId,
        conversationId,
        mine: true,
        text: body,
        status: "sending",
        createdAt: new Date().toISOString()
      }
    });

    const ack = await sendEncrypted({
      socket: connectSocket(),
      ring,
      peerId: peer.id,
      conversationId,
      text: body,
      clientId
    });

    if (ack.ok) {
      dispatch({
        type: "message",
        conversationId,
        view: toView(ack.message, myId, { ok: true, text: body })
      });
      onSent?.();
    } else {
      dispatch({
        type: "failed",
        conversationId,
        clientId,
        error: SEND_ERRORS[ack.error] ?? ack.error
      });
    }
  };

  const canSend = trust.state === "ok";

  const rows = [];
  let lastDay = "";
  for (const m of messages) {
    const key = dayKey(m.createdAt);
    if (key && key !== lastDay) {
      rows.push({ divider: true, key: `day-${key}`, label: dayLabel(m.createdAt) });
      lastDay = key;
    }
    rows.push({ divider: false, key: m.clientId ?? m.id, m });
  }

  const onKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form.requestSubmit();
    }
  };

  return (
    <div className="thread" aria-labelledby="thread-title">
      <header className="thread-head">
        <Link className="thread-back" to="/chat" aria-label="Back to chats">
          ←
        </Link>
        <span className="avatar" aria-hidden="true">
          {initialOf(peer.name)}
        </span>
        <div className="thread-who">
          <h2 id="thread-title">{peer.name}</h2>
          <small>
            {ROLE_LABELS[peer.role] ?? ""}
            {trust.state === "ok" ? " · End-to-end encrypted" : ""}
          </small>
        </div>
        <Link className="button-link" to={`/people/${peer.id}`}>
          View profile
        </Link>
      </header>

      {trust.state === "changed" && (
        <div role="alert" className="thread-note">
          <p>
            <strong>{peer.name}&apos;s security key changed.</strong> This can happen if they
            reinstalled or rotated their key, but it could also be someone in the middle. Compare
            this number with them by voice:
          </p>
          <pre aria-label="Security number">{trust.number}</pre>
          <button
            type="button"
            onClick={() => {
              acceptKey(store, peer.id, trust.publicKey);
              setTrust({ ...trust, state: "ok" });
            }}
          >
            The number matches, continue
          </button>
        </div>
      )}

      {trust.state === "error" && (
        <p role="alert" className="thread-note">
          {trust.message}
        </p>
      )}

      {trust.state === "ok" && (
        <details className="thread-verify">
          <summary>Verify security number</summary>
          <pre aria-label="Security number">{trust.number}</pre>
        </details>
      )}

      <ul
        ref={logRef}
        className="message-log"
        role="log"
        aria-label={`Messages with ${peer.name}`}
        aria-live="polite"
        aria-relevant="additions"
        tabIndex={0}
      >
        {nextCursor && (
          <li className="log-more">
            <button type="button" onClick={loadOlder} disabled={loadingOlder}>
              {loadingOlder ? "Loading…" : "Load older messages"}
            </button>
          </li>
        )}
        {olderFailed && (
          <li role="alert" className="log-more">
            Could not load older messages. Try again.
          </li>
        )}

        {messages.length === 0 && nextCursor !== undefined && (
          <li className="log-empty">No messages yet. Say hello to {peer.name}.</li>
        )}

        {rows.map((row) =>
          row.divider ? (
            <li key={row.key} className="day-divider">
              <span>{row.label}</span>
            </li>
          ) : (
            <li key={row.key} className={row.m.mine ? "message mine" : "message"}>
              <span className="sr-only">{row.m.mine ? "You" : peer.name}: </span>
              {row.m.problem ? (
                <em>{PROBLEMS[row.m.problem] ?? "Unreadable message"}</em>
              ) : (
                row.m.text
              )}
              <span className="message-meta">
                {row.m.createdAt && (
                  <time dateTime={row.m.createdAt}>{timeOf(row.m.createdAt)}</time>
                )}
                {row.m.mine && (
                  <>
                    {" "}
                    <span className={row.m.readAt ? "tick read" : "tick"} aria-hidden="true">
                      {tickFor(row.m)}
                    </span>
                    <span className="sr-only">{tickLabel(row.m)}</span>
                  </>
                )}
              </span>
              {row.m.error && <span role="alert">{row.m.error}</span>}
            </li>
          )
        )}
      </ul>

      {!canSend && (
        <p id="send-hint" className="hint thread-note">
          {HINTS[trust.state]}
        </p>
      )}

      <form className="message-form" onSubmit={send}>
        <label htmlFor="message-input" className="sr-only">
          Message to {peer.name}
        </label>
        <textarea
          id="message-input"
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={!canSend}
          placeholder="Write a message"
          maxLength={2000}
          autoComplete="off"
          aria-describedby={canSend ? undefined : "send-hint"}
        />
        <button disabled={!canSend || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
