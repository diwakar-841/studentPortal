import { io } from "socket.io-client";
import { getAccessToken, refreshAccessToken } from "../api/client.js";

let socket = null;
let retriedHandshake = false;

export const getSocket = () => socket;

export const connectSocket = () => {
  if (socket) {
    if (!socket.connected && !socket.active) socket.connect();
    return socket;
  }

  socket = io({
    autoConnect: false,
    withCredentials: true,

    auth: (send) => send({ token: getAccessToken() })
  });

  socket.on("disconnect", async (reason) => {
    if (reason !== "io server disconnect") return;
    if (await refreshAccessToken()) socket.connect();
  });

  socket.on("connect_error", async (error) => {
    const authProblem = ["AUTH_REQUIRED", "AUTH_INVALID"].includes(error.message);
    if (authProblem && !retriedHandshake) {
      retriedHandshake = true;
      if (await refreshAccessToken()) socket.connect();
    }
  });

  socket.on("connect", () => {
    retriedHandshake = false;
  });

  socket.connect();
  return socket;
};

export const disconnectSocket = () => {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
};
