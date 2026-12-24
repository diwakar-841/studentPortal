import { useEffect, useState } from "react";
import { useAuth } from "../auth/useAuth.js";
import { connectSocket, disconnectSocket } from "./socket.js";
import { NotificationContext } from "./useNotifications.js";

export const NotificationProvider = ({ children }) => {
  const { status } = useAuth();
  const [unread, setUnread] = useState(0);
  const [online, setOnline] = useState(false);

  useEffect(() => {
    if (status !== "in") disconnectSocket();
  }, [status]);

  useEffect(() => {
    if (status !== "in") return undefined;

    const socket = connectSocket();

    const onConnect = () => setOnline(true);
    const onDisconnect = () => setOnline(false);
    const onCount = ({ unreadCount }) => setUnread(unreadCount);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("notification:count", onCount);
    socket.on("notification:new", onCount);
    socket.on("notification:read", onCount);

    queueMicrotask(() => {
      if (socket.connected) setOnline(true);
    });

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("notification:count", onCount);
      socket.off("notification:new", onCount);
      socket.off("notification:read", onCount);
      setUnread(0);
      setOnline(false);
    };
  }, [status]);

  const signedIn = status === "in";

  return (
    <NotificationContext.Provider
      value={{ unread: signedIn ? unread : 0, online: signedIn && online }}
    >
      {children}
    </NotificationContext.Provider>
  );
};
