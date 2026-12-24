import { api } from "./client.js";

export const publishMyKey = (publicKey) =>
  api("/api/keys/me", { method: "PUT", body: { publicKey } });
export const getMyBackup = () => api("/api/keys/me/backup");
export const putMyBackup = (backup) =>
  api("/api/keys/me/backup", { method: "PUT", body: { backup } });
export const getCurrentKey = (userId) => api(`/api/keys/${encodeURIComponent(userId)}`);
export const getKeyHistory = (userId) => api(`/api/keys/${encodeURIComponent(userId)}/history`);
export const rotateMyKey = (publicKey, password) =>
  api("/api/keys/me/rotate", { method: "POST", body: { publicKey, password }, keepSession: true });
