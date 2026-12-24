import { getAccessToken } from "../api/client.js";

export const myUserId = () => {
  try {
    const part = (getAccessToken() ?? "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "="))).userId ?? null;
  } catch {
    return null;
  }
};
