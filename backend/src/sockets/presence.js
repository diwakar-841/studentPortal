import User from "../model/userModel.js";
import { logger } from "../config/logger.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const MAX_QUERY_IDS = 100;

const graceMS = () => Number(process.env.PRESENCE_GRACE_MS ?? 5000);

export const announceOnline = async (io, userId) => {
  const open = await io.in(`user:${userId}`).fetchSockets();

  if (open.length === 1) {
    io.to("role:admin").emit("presence:update", { userId, online: true });
  }
};

export const scheduleOffline = (io, userId) => {
  setTimeout(async () => {
    try {
      const open = await io.in(`user:${userId}`).fetchSockets();

      if (open.length > 0) {
        return;
      }

      const lastSeenAt = new Date();
      await User.updateOne({ _id: userId }, { $set: { lastSeenAt } });

      io.to("role:admin").emit("presence:update", { userId, online: false, lastSeenAt });
    } catch (error) {
      logger.warn({ err: error, userId }, "Could not process offline presence");
    }
  }, graceMS()).unref();
};

export const queryPresence = async (io, requester, userIds) => {
  const valid =
    Array.isArray(userIds) &&
    userIds.length > 0 &&
    userIds.length <= MAX_QUERY_IDS &&
    userIds.every((id) => typeof id === "string" && OBJECT_ID.test(id));

  if (!valid) {
    throw new Error("INVALID_IDS");
  }

  const filter = { _id: { $in: userIds } };

  if (requester.role !== "admin") {
    filter.role = "admin";
  }

  const users = await User.find(filter).select("lastSeenAt").lean();

  if (users.length === 0) return [];

  const sockets = await io.in(users.map((user) => `user:${user._id}`)).fetchSockets();
  const online = new Set(sockets.map((socket) => socket.data.user.id));

  return users.map((user) => ({
    userId: String(user._id),
    online: online.has(String(user._id)),
    lastSeenAt: user.lastSeenAt ?? null
  }));
};
