import { useEffect, useState } from "react";
import { listNotifications, markRead, markAllRead } from "../api/notifications.js";

import { getSocket } from "../realtime/socket.js";

import { applyNew, applyRead, appendPage } from "../realtime/notificationState.js";

import { useNotifications } from "../realtime/useNotifications.js";

import { isAdmin } from "../api/client.js";
import AnnounceForm from "../components/AnnounceForm.jsx";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

export default function Notifications() {
  const { unread } = useNotifications();

  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    listNotifications({}, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;

        setItems(data.notifications);
        setCursor(data.nextCursor);
        setStatus("ready");
      })
      .catch((e) => {
        if (e.name === "AbortError" || controller.signal.aborted) return;

        setError(e.message);
        setStatus("error");
      });

    return () => controller.abort();
  }, [attempt]);

  const retry = () => {
    setStatus("loading");
    setError("");
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;

    const onNew = ({ notification }) => setItems((list) => applyNew(list, notification));

    const onRead = (payload) => setItems((list) => applyRead(list, payload));

    socket.on("notification:new", onNew);
    socket.on("notification:read", onRead);

    return () => {
      socket.off("notification:new", onNew);
      socket.off("notification:read", onRead);
    };
  }, []);

  const more = async () => {
    try {
      const data = await listNotifications({ before: cursor });

      setItems((list) => appendPage(list, data.notifications));
      setCursor(data.nextCursor);
    } catch (e) {
      setError(e.message);
    }
  };

  const read = (id) => markRead(id).catch((e) => setError(e.message));

  const readAll = () => markAllRead().catch((e) => setError(e.message));

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={`${unread} unread`}
        back={{ to: "/", label: "Back" }}
        actions={
          <button disabled={unread === 0} onClick={readAll}>
            Mark all as read
          </button>
        }
      />

      {isAdmin() && <AnnounceForm />}

      {status === "loading" && <Loading />}

      {status === "error" && (
        <p role="alert">
          {error} <button onClick={retry}>Try again</button>
        </p>
      )}

      {status === "ready" && items.length === 0 && (
        <EmptyState icon="🔔" title="Nothing yet.">
          New announcements will appear here.
        </EmptyState>
      )}

      <ul className="notice-list">
        {items.map((n) => (
          <li key={n.id} className={n.readAt ? "notice" : "notice unread"}>
            {n.title}

            {n.body && <> - {n.body}</>}

            <small> {new Date(n.createdAt).toLocaleString()}</small>

            {!n.readAt && <button onClick={() => read(n.id)}>Mark read</button>}
          </li>
        ))}
      </ul>

      {cursor && <button onClick={more}>Load older</button>}
    </div>
  );
}
