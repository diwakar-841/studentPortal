import { api } from "./client.js";

const path = (id) => `/api/election/${encodeURIComponent(id)}`;

export const listElections = (signal) => api("/api/election", { signal });

export const getElection = (id, signal) => api(path(id), { signal });

export const createElection = (input) => api("/api/election", { method: "POST", body: input });

export const acceptNomination = (id) => api(`${path(id)}/candidacy`, { method: "POST", body: {} });

export const declineNomination = (id) => api(`${path(id)}/decline`, { method: "POST", body: {} });

export const declareResults = (id) => api(`${path(id)}/declare`, { method: "POST", body: {} });

export const castVote = (id, candidate) =>
  api(`${path(id)}/vote`, { method: "POST", body: { candidate } });
