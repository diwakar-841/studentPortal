import { api } from "./client.js";

export const getPerson = (id, signal) => api(`/api/people/${encodeURIComponent(id)}`, { signal });
