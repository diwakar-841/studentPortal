import { useCallback, useEffect, useReducer, useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import Icon from "../components/Icon.jsx";
import Loading from "../components/Loading.jsx";
import { getConversation, listContacts, openConversation } from "../api/chat.js";
import { openMessage } from "../crypto/chat.js";
import { connectSocket } from "../realtime/socket.js";
import { chatReducer, initialState, toView } from "./chatState.js";
import { fetchConversations } from "./conversations.js";
import { initialOf, listTime } from "./format.js";
import { myUserId } from "./me.js";
import Thread from "./Thread.jsx";
import { useKeyring } from "./useKeyring.js";

const ROLE_LABELS = { admin: "Admin", teacher: "Teacher", user: "Student" };

export default function ChatShell() {
  const { id: activeId } = useParams();
  const navigate = useNavigate();
  const { ring, directory, lock } = useKeyring();
  const myId = myUserId();

  const [conversations, setConversations] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [chat, dispatch] = useReducer(chatReducer, initialState);
  const [version, setVersion] = useState(0);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState([]);
  const [picking, setPicking] = useState(false);
  const [extra, setExtra] = useState(null);

  const refresh = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;

    fetchConversations(myId, ring, directory)
      .then((list) => {
        if (cancelled) return;
        setConversations(list);
        setStatus("ready");
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e.message);
        setStatus((current) => (current === "loading" ? "error" : current));
      });

    return () => {
      cancelled = true;
    };
  }, [myId, ring, directory, version]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        listContacts(query.trim(), controller.signal)
          .then((data) => setFound(data.contacts))
          .catch(() => {});
      },
      query ? 250 : 0
    );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const socket = connectSocket();

    const onNew = async (payload, ack) => {
      ack?.(true);
      const opened = await openMessage(payload, myId, ring, directory);
      dispatch({
        type: "message",
        conversationId: payload.conversationId,
        view: toView(payload, myId, opened)
      });
      refresh();
    };
    const onDelivered = (d) =>
      dispatch({
        type: "delivered",
        conversationId: d.conversationId,
        messageIds: d.messageIds,
        at: new Date().toISOString()
      });
    const onRead = (d) => {
      dispatch({
        type: "read",
        conversationId: d.conversationId,
        readBy: d.readBy,
        myId,
        at: d.at
      });
      refresh();
    };
    const onKeyChanged = ({ userId }) => directory.forget(userId);

    socket.on("message:new", onNew);
    socket.on("messages:delivered", onDelivered);
    socket.on("messages:read", onRead);
    socket.on("key:changed", onKeyChanged);

    return () => {
      socket.off("message:new", onNew);
      socket.off("messages:delivered", onDelivered);
      socket.off("messages:read", onRead);
      socket.off("key:changed", onKeyChanged);
    };
  }, [myId, ring, directory, refresh]);

  const startWith = async (userId) => {
    try {
      const { conversation } = await openConversation(userId);
      setPicking(false);
      setQuery("");
      refresh();
      navigate(`/chat/${conversation.id}`);
    } catch (e) {
      setError(e.message);
    }
  };

  const retry = () => {
    setError("");
    setStatus("loading");
    refresh();
  };

  const listed = conversations.find((c) => c.id === activeId);

  useEffect(() => {
    if (!activeId || status !== "ready" || listed) return undefined;
    let cancelled = false;

    getConversation(activeId)
      .then((data) => {
        if (!cancelled) setExtra({ ...data.conversation, preview: "" });
      })
      .catch(() => {
        if (!cancelled) setExtra(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeId, status, listed]);

  const active = listed ?? (extra?.id === activeId ? extra : undefined);
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? conversations.filter((c) => (c.other?.name ?? "").toLowerCase().includes(needle))
    : conversations;
  const showPeople = picking || needle !== "" || (status === "ready" && conversations.length === 0);

  return (
    <div className="chat-app" data-view={active?.other ? "thread" : "list"}>
      <nav className="chat-sidebar" aria-label="Conversations">
        <div className="chat-sidebar-head">
          <h1>Chats</h1>
          <div className="chat-tools">
            <button
              type="button"
              className={picking ? "chat-tool on" : "chat-tool"}
              aria-pressed={picking}
              onClick={() => setPicking((v) => !v)}
            >
              New chat
            </button>
            <Link className="chat-tool" to="/chat/keys">
              Rotate key
            </Link>
            <button type="button" className="chat-tool" onClick={lock}>
              Lock
            </button>
          </div>
        </div>

        <label className="chat-search">
          <span className="sr-only">Find a person by name or email</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people or chats"
            autoComplete="off"
          />
        </label>

        {error && status !== "error" && <p role="alert">{error}</p>}

        <div className="chat-scroll">
          {status === "loading" && <Loading label="Loading conversations…" />}

          {status === "error" && (
            <div role="alert">
              <p>Could not load conversations: {error}</p>
              <button type="button" onClick={retry}>
                Try again
              </button>
            </div>
          )}

          {status === "ready" && !picking && shown.length > 0 && (
            <ul className="chat-list">
              {shown.map((c) => (
                <li key={c.id}>
                  <NavLink className="conversation-link" to={`/chat/${c.id}`}>
                    <span className="avatar" aria-hidden="true">
                      {initialOf(c.other?.name)}
                    </span>
                    <span className="chat-row-body">
                      <span className="chat-row-top">
                        <strong>{c.other?.name ?? "Unknown"}</strong>
                        <time dateTime={c.lastMessageAt ?? undefined}>
                          {listTime(c.lastMessageAt)}
                        </time>
                      </span>
                      <span className="chat-row-bottom">
                        <span className="conversation-preview">
                          {c.preview || ROLE_LABELS[c.other?.role]}
                        </span>
                        {c.unreadCount > 0 && (
                          <>
                            <span className="badge" aria-hidden="true">
                              {c.unreadCount}
                            </span>
                            <span className="sr-only">, {c.unreadCount} unread</span>
                          </>
                        )}
                      </span>
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          )}

          {status === "ready" && !picking && conversations.length > 0 && shown.length === 0 && (
            <p className="hint">No chats match “{query.trim()}”.</p>
          )}

          {showPeople && (
            <>
              <h2 className="chat-group">Start a chat</h2>
              <ul className="chat-list">
                {found.length === 0 && <li className="hint">No one found.</li>}
                {found.map((u) => (
                  <li key={u.id} className="person-row">
                    <button
                      type="button"
                      className="conversation-link"
                      onClick={() => startWith(u.id)}
                    >
                      <span className="avatar" aria-hidden="true">
                        {initialOf(u.name)}
                      </span>
                      <span className="chat-row-body">
                        <strong>{u.name}</strong>
                        <span className="conversation-preview">
                          {ROLE_LABELS[u.role]}
                          {u.department ? ` · ${u.department}` : ""}
                        </span>
                      </span>
                    </button>
                    <Link className="person-profile" to={`/people/${u.id}`}>
                      View profile
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </nav>

      <div className="chat-pane" role="region" aria-label="Conversation">
        {active?.other ? (
          <Thread
            key={active.id}
            conversation={active}
            messages={chat.messages[active.id] ?? []}
            nextCursor={chat.cursors[active.id]}
            dispatch={dispatch}
            myId={myId}
            onSent={refresh}
          />
        ) : (
          <div className="chat-empty">
            <span className="avatar" aria-hidden="true">
              <Icon name="chat" />
            </span>
            <h2>Your messages</h2>
            <p className="hint">
              Pick a chat on the left, or choose “New chat” to message someone. Only you and the
              other person can read what you send.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
