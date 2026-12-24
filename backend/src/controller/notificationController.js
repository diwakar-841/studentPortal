import {
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
  announce
} from "../service/notificationService.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;

export const getNotifications = async (req, res, next) => {
  try {
    const { limit, before } = req.query;
    let parsedLimit = 20;

    if (limit !== undefined) {
      if (
        typeof limit !== "string" ||
        !/^\d+$/.test(limit) ||
        Number(limit) < 1 ||
        Number(limit) > 50
      ) {
        return res.status(400).json({ message: "limit must be an integer between 1 and 50" });
      }
      parsedLimit = Number(limit);
    }

    if (before !== undefined && (typeof before !== "string" || !OBJECT_ID.test(before))) {
      return res.status(400).json({ message: "before must be a notification id" });
    }

    const result = await listNotifications(req.user.userId, { limit: parsedLimit, before });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

export const getUnreadCount = async (req, res, next) => {
  try {
    return res.status(200).json({ unreadCount: await unreadCount(req.user.userId) });
  } catch (error) {
    return next(error);
  }
};

export const readNotification = async (req, res, next) => {
  try {
    const count = await markRead(req.user.userId, req.params.id);
    return res.status(200).json({ message: "Marked as read", unreadCount: count });
  } catch (error) {
    return next(error);
  }
};

export const readAllNotifications = async (req, res, next) => {
  try {
    const updated = await markAllRead(req.user.userId);
    return res.status(200).json({ message: "All marked as read", updated });
  } catch (error) {
    return next(error);
  }
};

export const announceToAll = async (req, res, next) => {
  try {
    const { title, body, audience } = req.body;
    const sent = await announce({ title, body, audience });
    return res.status(201).json({ message: "Announcement sent", sent });
  } catch (error) {
    return next(error);
  }
};
