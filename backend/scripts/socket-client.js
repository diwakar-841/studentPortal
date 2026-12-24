import { io } from "socket-io-client";

const socket = io(process.env.URL || "http://localhost:5000", {
  auth: (callback) => callback({ token: process.env.TOKEN }),
  transports: ["websocket"]
});

socket.on("ready", (info) => console.log("ready", info));

socket.on("auth:expired", () => console.log("token expired, reconnect with new one"));

socket.on("connect_error", (error) => console.log("refused:", error.message));

socket.on("disconnect", (reason) => console.log("reason:", reason));

socket.on("notification:new", (payload) =>
  console.log("new:", payload.notification.title, "unread:", payload.unreadCount)
);
socket.on("notification:count", (payload) => console.log("badge:", payload.unreadCount));
socket.on("notification:read", (payload) => console.log("read sync:", payload));
