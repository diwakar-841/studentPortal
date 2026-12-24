import { api } from "./client.js";

export const listNotifications = ({ before, limit = 20 } = {}, signal) => {
  const query = new URLSearchParams({ limit: String(limit) });
  if (before) query.set("before", before);
  return api(`/api/notification?${query}`, { signal });
};

export const markRead = (id) =>
  api(`/api/notification/${encodeURIComponent(id)}/read`, { method: "PATCH" });
export const markAllRead = () => api("/api/notification/read-all", { method: "POST" });

export const announce = (title, body, audience = "all") =>
  api("/api/notification/announce", { method: "POST", body: { title, body, audience } });
