import { api } from "./client.js";

export const changePassword = (currentPassword, newPassword) =>
  api("/api/auth/change-password", {
    method: "POST",
    body: { currentPassword, newPassword },
    keepSession: true
  });

export const listSessions = (signal) => api("/api/auth/sessions", { signal });

export const revokeSession = (id) =>
  api(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });

export const logoutEverywhere = () => api("/api/auth/logout-all", { method: "POST" });

export const getProfile = (signal) => api("/api/auth/profile", { signal });

export const saveDepartment = (department) =>
  api("/api/auth/profile", { method: "PATCH", body: { department }, keepSession: true });
