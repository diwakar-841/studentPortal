import {
  getOrCreateConversation,
  listConversations,
  getConversation,
  listMessages,
  markConversationRead,
  contactRoles
} from "../service/chatService.js";
import User from "../model/userModel.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;

export const openConversation = async (req, res, next) => {
  try {
    const conversation = await getOrCreateConversation(
      { id: req.user.userId, role: req.user.role },
      req.body.userId
    );

    return res.status(200).json({ conversation });
  } catch (error) {
    return next(error);
  }
};

export const getConversations = async (req, res, next) => {
  try {
    return res.status(200).json({ conversations: await listConversations(req.user.userId) });
  } catch (error) {
    return next(error);
  }
};

export const getConversationById = async (req, res, next) => {
  try {
    return res
      .status(200)
      .json({ conversation: await getConversation(req.user.userId, req.params.id) });
  } catch (error) {
    return next(error);
  }
};

export const getMessages = async (req, res, next) => {
  try {
    const { limit, before } = req.query;
    let parsedLimit = 30;

    if (limit !== undefined) {
      if (
        typeof limit !== "string" ||
        !/^\d+$/.test(limit) ||
        Number(limit) < 1 ||
        Number(limit) > 100
      ) {
        return res.status(400).json({ message: "limit must be an integer between 1 and 100" });
      }
      parsedLimit = Number(limit);
    }

    if (before !== undefined && (typeof before !== "string" || !OBJECT_ID.test(before))) {
      return res.status(400).json({ message: "before must be a message id" });
    }

    const result = await listMessages(req.user.userId, req.params.id, {
      limit: parsedLimit,
      before
    });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

export const readConversation = async (req, res, next) => {
  try {
    const updated = await markConversationRead(req.user.userId, req.params.id);
    return res.status(200).json({ message: "Marked as read", updated });
  } catch (error) {
    return next(error);
  }
};

export const listAdmins = async (req, res, next) => {
  try {
    const admins = await User.find({
      role: "admin",
      emailVerified: true,
      _id: { $ne: req.user.userId }
    })
      .select("name")
      .limit(50)
      .lean();

    return res.status(200).json({
      admins: admins.map((admin) => ({ id: String(admin._id), name: admin.name }))
    });
  } catch (error) {
    return next(error);
  }
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const listContacts = async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 50) : "";
    const filter = {
      emailVerified: true,
      _id: { $ne: req.user.userId },
      role: { $in: contactRoles(req.user.role) }
    };

    if (q) {
      const pattern = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ name: pattern }, { email: pattern }];
    }

    const users = await User.find(filter)
      .select("name email role department")
      .sort({ name: 1 })
      .limit(20)
      .lean();

    return res.status(200).json({
      contacts: users.map((user) => ({
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department ?? null
      }))
    });
  } catch (error) {
    return next(error);
  }
};
