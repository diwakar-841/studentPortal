import { api } from "./client.js";

export const listAudit = ({ action, outcome, beforeSeq, limit = 25 }, signal) => {
  const query = new URLSearchParams({ limit: String(limit) });

  if (action) query.set("action", action);
  if (outcome) query.set("outcome", outcome);
  if (beforeSeq) query.set("beforeSeq", String(beforeSeq));

  return api(`/api/admin/audit?${query}`, { signal });
};

export const verifyAudit = () => api("/api/admin/audit/verify");
