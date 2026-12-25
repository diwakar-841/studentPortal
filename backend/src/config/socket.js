import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import Session from "../model/sessionModel.js";
import { logger } from "../config/logger.js";
import Notification from "../model/notificationModel.js";
import { createTokenBucket } from "../utils/tokenBucket.js";
import { announceOnline, scheduleOffline, queryPresence } from "../sockets/presence.js";

const MAX_CONNECTION_PER_USER = 5;

let io;

const connectionHandlers = [];

export const registerConnectionHandler = (handler) => {
  connectionHandlers.push(handler);
};

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || "http://localhost:3000",
      credentials: true
    },
    maxHttpBufferSize: 100 * 1024
  });
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== "string" || !token) {
        return next(new Error("AUTH_REQUIRED"));
      }
      const payload = jwt.verify(token, process.env.JWT_SECRET, {
        algorithms: ["HS256"]
      });
      if (payload.mcp) {
        return next(new Error("PASSWORD_CHANGE_REQUIRED"));
      }
      const sessionActive = await Session.exists({
        _id: payload.sid,
        user: payload.userId,
        revokedAt: null,
        expiresAt: { $gt: new Date() }
      });
      if (!sessionActive) {
        return next(new Error("SESSION_REVOKED"));
      }
      const open = await io.in(`user:${payload.userId}`).fetchSockets();
      if (open.length >= MAX_CONNECTION_PER_USER) {
        return next(new Error("TOO_MANY_CONNECTIONS"));
      }
      socket.data.user = {
        id: payload.userId,
        role: payload.role,
        sid: payload.sid
      };
      socket.data.tokenExp = payload.exp;
      return next();
    } catch {
      return next(new Error("AUTH_INVALID"));
    }
  });

  io.on("connection", (socket) => {
    const { id, role, sid } = socket.data.user;

    socket.join([`user:${id}`, `session:${sid}`, `role:${role}`]);

    const msUntilExpiry = socket.data.tokenExp * 1000 - Date.now();

    const expiryTimer = setTimeout(
      () => {
        socket.emit("auth:expired");
        socket.disconnect(true);
      },
      Math.max(msUntilExpiry, 0)
    );
    const allowedEvent = createTokenBucket({
      capacity: Number(process.env.SOCKET_EVENT_BURST) || 20,
      refillPerSecond: Number(process.env.SOCKET_EVENT_RATE) || 2
    });
    let violations = 0;
    socket.use((packet, next) => {
      if (allowedEvent()) {
        return next();
      }
      violations += 1;

      const ack = packet[packet.length - 1];
      if (typeof ack === "function") {
        ack({ ok: false, error: "RATE_LIMITED" });
      } else {
        socket.emit("rate_limited", { event: packet[0] });
      }
      if (violations >= 20) {
        socket.disconnect(true);
      }
    });

    announceOnline(io, id).catch((error) =>
      logger.warn({ err: error }, "Could not announce presence")
    );

    socket.on("disconnect", (reason) => {
      clearTimeout(expiryTimer);
      logger.info(
        {
          event: "socket_disconnected",
          userId: id,
          socketId: socket.id,
          reason
        },
        "socket disconnected"
      );
      scheduleOffline(io, id);
    });
    socket.on("ping:check", (ack) => {
      if (typeof ack === "function") {
        ack({ ok: true, serverTime: Date.now() });
      }
    });

    socket.on("presence:query", async (userIds, ack) => {
      if (typeof ack !== "function") return;
      try {
        const users = await queryPresence(io, socket.data.user, userIds);
        ack({ ok: true, users });
      } catch (error) {
        if (error.message !== "INVALID_IDS") {
          logger.warn({ err: error }, "presence:query failed");
        }
        ack({ ok: false, error: error.message === "INVALID_IDS" ? "INVALID_IDS" : "SERVER_ERROR" });
      }
    });

    logger.info(
      {
        event: "socket_connected",
        userId: id,
        socketId: socket.id
      },
      "socket connected"
    );

    socket.emit("ready", { userId: id, role });

    for (const handler of connectionHandlers) {
      handler(io, socket);
    }
    Notification.countDocuments({ user: id, readAt: null })
      .then((unreadCount) => socket.emit("notification:count", { unreadCount }))
      .catch((error) => logger.warn({ err: error }, "Could not send unread count"));
  });
  return io;
};

export const emitToUser = (userId, event, payload) => {
  io?.to(`user:${userId}`).emit(event, payload);
};

export const emitToRole = (role, event, payload) => {
  io?.to(`role:${role}`).emit(event, payload);
};

export const emitToRoom = (room, event, payload) => {
  io?.local.to(room).emit(event, payload);
};

export const disconnectSession = (sessionId) => {
  io?.in(`session:${sessionId}`).disconnectSockets(true);
};

export const disconnectUser = (userId) => {
  io?.in(`user:${userId}`).disconnectSockets(true);
};

export const closeSocket = (callback) => {
  if (io) {
    io.close(callback);
  } else if (callback) {
    callback();
  }
};

export const emitToUserWithAck = (userId, event, payload, timeoutMs = 3000) =>
  new Promise((resolve) => {
    if (!io) return resolve(false);

    const timer = setTimeout(() => resolve(false), timeoutMs + 500);

    io.to(`user:${userId}`)
      .timeout(timeoutMs)
      .emit(event, payload, (error, response) => {
        clearTimeout(timer);
        resolve(Array.isArray(response) && response.length > 0);
      });
  });
