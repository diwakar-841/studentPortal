import { NavLink } from "react-router-dom";
import Icon from "./Icon.jsx";
import { useNotifications } from "../realtime/useNotifications.js";

export default function NotificationBell() {
  const { unread, online } = useNotifications();

  return (
    <NavLink to="/notifications" aria-label={`Notifications, ${unread} unread`}>
      <span className="nav-icon" aria-hidden="true">
        <Icon name="bell" />
      </span>
      Notifications
      {unread > 0 && (
        <span className="badge" aria-hidden="true">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
      <span
        className={online ? "dot live" : "dot"}
        title={online ? "Live" : "Offline: reconnecting"}
        aria-hidden="true"
      />
    </NavLink>
  );
}
