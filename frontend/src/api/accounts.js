import { api } from "./client.js";

export const createAccount = (account) => api("/api/accounts", { method: "POST", body: account });
