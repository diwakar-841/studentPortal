import { api } from "./client.js";

export const listAdmins = () => api("/api/chat/admins");
export const listContacts = (q, signal) =>
  api(`/api/chat/contacts?q=${encodeURIComponent(q)}`, { signal });
export const openConversation = (userId) =>
  api("/api/chat/conversations", { method: "POST", body: { userId } });
export const getConversation = (id) => api(`/api/chat/conversations/${encodeURIComponent(id)}`);
export const listConversations = () => api("/api/chat/conversations");

export const listMessages = (conversationId, { before, limit = 30 } = {}) => {
  const query = new URLSearchParams({ limit: String(limit) });
  if (before) query.set("before", before);
  return api(`/api/chat/conversations/${encodeURIComponent(conversationId)}/messages?${query}`);
};

export const markRead = (conversationId) =>
  api(`/api/chat/conversations/${encodeURIComponent(conversationId)}/read`, { method: "POST" });
