import http from "node:http";
import { io as connect } from "socket.io-client";
import app from "../../src/app.js";
import { initSocket, closeSocket } from "../../src/config/socket.js";

let server;
let url;
let clients = [];

export const startSocketServer = async () => {
  server = http.createServer(app);
  initSocket(server);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, resolve);
  });

  url = `http://localhost:${server.address().port}`;
};

export const stopSocketServer = async () => {
  disconnectAll();
  await new Promise((resolve) => closeSocket(resolve));
};

export const disconnectAll = () => {
  clients.forEach((client) => client.disconnect());
  clients = [];
};

export const connectAs = (token) =>
  new Promise((resolve, reject) => {
    const socket = connect(url, {
      auth: { token },
      transports: ["websocket"],
      reconnection: false
    });

    clients.push(socket);
    socket.on("ready", () => resolve(socket));
    socket.on("connect_error", reject);
  });

export const waitFor = (socket, event, ms = 3000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), ms);

    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
