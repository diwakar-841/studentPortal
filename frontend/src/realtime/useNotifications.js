import { createContext, useContext } from "react";

export const NotificationContext = createContext({ unread: 0, online: false });

export const useNotifications = () => useContext(NotificationContext);
