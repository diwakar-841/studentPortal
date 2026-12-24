import mongoose from "mongoose";
import Notification from "../model/notificationModel.js";
import User from "../model/userModel.js";
import AppError from "../utils/AppError.js";
import { emitToUser } from "../config/socket.js";

const toPayload = (notification) => ({
  id: notification._id,
  type: notification.type,
  title: notification.title,
  body: notification.body,
  data: notification.data,
  readAt: notification.readAt,
  createdAt: notification.createdAt
});

export const unreadCount = (userId) => Notification.countDocuments({ user: userId, readAt: null });

export const createNotification = async ({ user, type, title, body = "", data = {} }) => {
  const notification = await Notification.create({ user, type, title, body, data });

  emitToUser(String(user), "notification:new", {
    notification: toPayload(notification),
    unreadCount: await unreadCount(user)
  });

  return notification;
};

export const notifyUsers = async (userIds, { type, title, body = "", data = {} }) => {
  if (userIds.length === 0) return;

  const saved = await Notification.insertMany(
    userIds.map((user) => ({ user, type, title, body, data }))
  );

  const counts = await Notification.aggregate([
    {
      $match: {
        user: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) },
        readAt: null
      }
    },
    { $group: { _id: "$user", count: { $sum: 1 } } }
  ]);

  const countByUser = new Map(counts.map((row) => [String(row._id), row.count]));

  for (const notification of saved) {
    emitToUser(String(notification.user), "notification:new", {
      notification: toPayload(notification),
      unreadCount: countByUser.get(String(notification.user)) ?? 1
    });
  }
};

export const announce = async ({ title, body = "", audience = "all" }) => {
  if (typeof title !== "string" || !title.trim() || title.length > 120) {
    throw new AppError("title is required (max 120 characters)", 400);
  }

  if (typeof body !== "string" || body.length > 500) {
    throw new AppError("body must be at most 500 characters", 400);
  }

  const target = typeof audience === "string" ? audience.toUpperCase() : "";

  if (target !== "ALL" && !["BSC", "BCA", "BTECH"].includes(target)) {
    throw new AppError("audience must be all, BSC, BCA or BTECH", 400);
  }

  const userIds = await User.distinct("_id", {
    emailVerified: true,
    ...(target === "ALL" ? {} : { department: target })
  });

  await notifyUsers(userIds, {
    type: "announcement",
    title: title.trim(),
    body: body.trim()
  });

  return userIds.length;
};

export const listNotifications = async (userId, { limit, before }) => {
  const filter = { user: userId };

  if (before) {
    filter._id = { $lt: before };
  }

  const rows = await Notification.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  return {
    notifications: items.map(toPayload),
    nextCursor: hasMore ? String(items[items.length - 1]._id) : null
  };
};

export const markRead = async (userId, notificationId) => {
  const result = await Notification.updateOne(
    { _id: notificationId, user: userId, readAt: null },
    { $set: { readAt: new Date() } }
  );

  if (
    result.matchedCount === 0 &&
    !(await Notification.exists({ _id: notificationId, user: userId }))
  ) {
    throw new AppError("Notification not found", 404);
  }

  const count = await unreadCount(userId);

  emitToUser(String(userId), "notification:read", {
    notificationId: String(notificationId),
    unreadCount: count
  });

  return count;
};

export const markAllRead = async (userId) => {
  const result = await Notification.updateMany(
    { user: userId, readAt: null },
    { $set: { readAt: new Date() } }
  );

  emitToUser(String(userId), "notification:read", { all: true, unreadCount: 0 });

  return result.modifiedCount;
};
