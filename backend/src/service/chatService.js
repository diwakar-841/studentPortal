import mongoose from "mongoose";

import Conversation from "../model/conversationModel.js";
import Message from "../model/messageModel.js";
import User from "../model/userModel.js";
import UserKey from "../model/userKeyModel.js";

import AppError from "../utils/AppError.js";
import { logger } from "../config/logger.js";
import { emitToUser, emitToUserWithAck } from "../config/socket.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const CLIENT_ID = /^[\w-]{8,64}$/;
const MAX_CIPHERTEXT = 8192;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const NONCE = /^[A-Za-z0-9+/]{32}$/;

const pairKeyOf = (a, b) => [String(a), String(b)].sort().join(":");

const assertEnvelope = ({ ciphertext, nonce }) => {
  if (
    typeof ciphertext !== "string" ||
    ciphertext.length > MAX_CIPHERTEXT ||
    !BASE64.test(ciphertext) ||
    Buffer.from(ciphertext, "base64").length < 17
  ) {
    throw new AppError("ciphertext is invalid", 400);
  }

  if (typeof nonce !== "string" || !NONCE.test(nonce)) {
    throw new AppError("nonce is invalid", 400);
  }
};

const assertKeyId = (value, field) => {
  if (typeof value !== "string" || !OBJECT_ID.test(value)) {
    throw new AppError(`${field} is invalid`, 400);
  }
};

export const toMessagePayload = (message) => ({
  id: message._id,
  conversationId: message.conversation,
  senderId: message.sender,
  recipientId: message.recipient,
  ciphertext: message.ciphertext,
  nonce: message.nonce,
  senderKeyId: message.senderKey,
  recipientKeyId: message.recipientKey,
  clientId: message.clientId,
  deliveredAt: message.deliveredAt,
  readAt: message.readAt,
  createdAt: message.createdAt
});

const toConversationView = (conversation, userId, unreadCount) => {
  const other = conversation.participants.find(
    (participant) => String(participant._id) !== String(userId)
  );

  return {
    id: conversation._id,
    other: other
      ? {
          id: other._id,
          name: other.name,
          role: other.role
        }
      : null,
    lastMessage: conversation.lastMessage ? toMessagePayload(conversation.lastMessage) : null,
    lastMessageAt: conversation.lastMessageAt,
    unreadCount
  };
};

const requireConversation = async (userId, conversationId) => {
  if (typeof conversationId !== "string" || !OBJECT_ID.test(conversationId)) {
    throw new AppError("Conversation not found", 404);
  }

  const conversation = await Conversation.findOne({
    _id: conversationId,
    participants: userId
  });

  if (!conversation) {
    throw new AppError("Conversation not found", 404);
  }

  return conversation;
};

export const canMessage = (fromRole, toRole) =>
  fromRole === "admin" ||
  toRole === "admin" ||
  (fromRole === "teacher" && toRole === "user") ||
  (fromRole === "user" && toRole === "teacher");

export const contactRoles = (role) =>
  role === "admin"
    ? ["admin", "teacher", "user"]
    : role === "teacher"
      ? ["admin", "user"]
      : ["admin", "teacher"];

export const getOrCreateConversation = async (requester, targetUserId) => {
  if (typeof targetUserId !== "string" || !OBJECT_ID.test(targetUserId)) {
    throw new AppError("userId must be a valid id", 400);
  }

  if (targetUserId === String(requester.id)) {
    throw new AppError("You cannot message yourself", 400);
  }

  const target = await User.findOne({
    _id: targetUserId,
    emailVerified: true
  })
    .select("role")
    .lean();

  if (!target) {
    throw new AppError("User not found", 404);
  }

  if (!canMessage(requester.role, target.role)) {
    throw new AppError("You cannot message this person", 403);
  }

  const pairKey = pairKeyOf(requester.id, targetUserId);

  let conversation;

  try {
    conversation = await Conversation.findOneAndUpdate(
      { pairKey },
      {
        $setOnInsert: {
          participants: [requester.id, targetUserId]
        }
      },
      {
        upsert: true,
        returnDocument: "after"
      }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;

    conversation = await Conversation.findOne({ pairKey });
  }

  await conversation.populate([
    { path: "participants", select: "name role" },
    { path: "lastMessage" }
  ]);

  return toConversationView(conversation, requester.id, 0);
};

export const getConversation = async (userId, conversationId) => {
  const conversation = await requireConversation(userId, conversationId);

  await conversation.populate([
    { path: "participants", select: "name role" },
    { path: "lastMessage" }
  ]);

  const unread = await Message.countDocuments({
    conversation: conversation._id,
    sender: { $ne: userId },
    readAt: null
  });

  return toConversationView(conversation, userId, unread);
};

export const listConversations = async (userId) => {
  const conversations = await Conversation.find({
    participants: userId,
    lastMessageAt: { $ne: null }
  })
    .sort({ lastMessageAt: -1 })
    .limit(50)
    .populate("participants", "name role")
    .populate("lastMessage");

  const counts = await Message.aggregate([
    {
      $match: {
        conversation: {
          $in: conversations.map((conversation) => conversation._id)
        },
        sender: {
          $ne: new mongoose.Types.ObjectId(userId)
        },
        readAt: null
      }
    },
    {
      $group: {
        _id: "$conversation",
        count: { $sum: 1 }
      }
    }
  ]);

  const countById = new Map(counts.map((row) => [String(row._id), row.count]));

  return conversations.map((conversation) =>
    toConversationView(conversation, userId, countById.get(String(conversation._id)) ?? 0)
  );
};

export const listMessages = async (userId, conversationId, { limit, before }) => {
  await requireConversation(userId, conversationId);

  const filter = {
    conversation: new mongoose.Types.ObjectId(conversationId)
  };

  if (before) {
    if (!OBJECT_ID.test(before)) {
      throw new AppError("Invalid message cursor", 400);
    }

    filter._id = { $lt: before };
  }

  const rows = await Message.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  return {
    messages: items.map(toMessagePayload),
    nextCursor: hasMore ? String(items[items.length - 1]._id) : null
  };
};

const deliverMessage = async (message, conversation, recipientId) => {
  const payload = toMessagePayload(message);

  emitToUser(String(message.sender), "message:new", payload);

  const delivered = await emitToUserWithAck(String(recipientId), "message:new", payload);

  if (!delivered) return;

  await Message.updateOne(
    {
      _id: message._id,
      deliveredAt: null
    },
    {
      $set: {
        deliveredAt: new Date()
      }
    }
  );

  emitToUser(String(message.sender), "messages:delivered", {
    conversationId: String(conversation._id),
    messageIds: [String(message._id)]
  });
};

export const sendMessage = async ({
  senderId,
  conversationId,
  ciphertext,
  nonce,
  senderKeyId,
  recipientKeyId,
  clientId
}) => {
  assertEnvelope({ ciphertext, nonce });

  assertKeyId(senderKeyId, "senderKeyId");
  assertKeyId(recipientKeyId, "recipientKeyId");

  if (typeof clientId !== "string" || !CLIENT_ID.test(clientId)) {
    throw new AppError("clientId must be 8-64 letters, digits, - or _", 400);
  }

  const conversation = await requireConversation(senderId, conversationId);

  const existing = await Message.findOne({
    conversation: conversation._id,
    sender: senderId,
    clientId
  });

  if (existing) {
    return {
      message: existing,
      duplicate: true
    };
  }

  const recipientId = conversation.participants.find(
    (participant) => String(participant) !== String(senderId)
  );

  const [senderKey, recipientKey] = await Promise.all([
    UserKey.findOne({
      _id: senderKeyId,
      user: senderId,
      active: true
    })
      .select("_id")
      .lean(),

    UserKey.findOne({
      _id: recipientKeyId,
      user: recipientId,
      active: true
    })
      .select("_id")
      .lean()
  ]);

  if (!senderKey) {
    throw new AppError("STALE_SENDER_KEY", 409);
  }

  if (!recipientKey) {
    throw new AppError("STALE_RECIPIENT_KEY", 409);
  }

  let message;

  try {
    message = await Message.create({
      conversation: conversation._id,
      sender: senderId,
      recipient: recipientId,
      ciphertext,
      nonce,
      senderKey: senderKeyId,
      recipientKey: recipientKeyId,
      clientId
    });
  } catch (error) {
    if (error.code !== 11000) throw error;

    const winner = await Message.findOne({
      conversation: conversation._id,
      sender: senderId,
      clientId
    });

    if (winner) {
      return {
        message: winner,
        duplicate: true
      };
    }

    throw new AppError("NONCE_REUSED", 409);
  }

  await Conversation.updateOne(
    {
      _id: conversation._id,
      $or: [
        { lastMessageAt: null },
        {
          lastMessageAt: {
            $lte: message.createdAt
          }
        }
      ]
    },
    {
      $set: {
        lastMessage: message._id,
        lastMessageAt: message.createdAt
      }
    }
  );

  deliverMessage(message, conversation, recipientId).catch((error) =>
    logger.warn({ err: error }, "Could not deliver message")
  );

  return {
    message,
    duplicate: false
  };
};

export const deliverPending = async (userId) => {
  const conversations = await Conversation.find({
    participants: userId
  })
    .select("_id")
    .lean();

  if (conversations.length === 0) return;

  const pending = await Message.find({
    conversation: {
      $in: conversations.map((conversation) => conversation._id)
    },
    sender: { $ne: userId },
    deliveredAt: null
  })
    .select("_id conversation sender")
    .limit(500)
    .lean();

  if (pending.length === 0) return;

  await Message.updateMany(
    {
      _id: {
        $in: pending.map((message) => message._id)
      }
    },
    {
      $set: {
        deliveredAt: new Date()
      }
    }
  );

  const groups = new Map();

  for (const message of pending) {
    const key = `${message.sender}:${message.conversation}`;

    if (!groups.has(key)) {
      groups.set(key, {
        senderId: String(message.sender),
        conversationId: String(message.conversation),
        messageIds: []
      });
    }

    groups.get(key).messageIds.push(String(message._id));
  }

  for (const group of groups.values()) {
    emitToUser(group.senderId, "messages:delivered", {
      conversationId: group.conversationId,
      messageIds: group.messageIds
    });
  }
};

export const markConversationRead = async (userId, conversationId) => {
  const conversation = await requireConversation(userId, conversationId);

  const now = new Date();

  const others = {
    conversation: conversation._id,
    sender: { $ne: userId }
  };

  await Message.updateMany(
    {
      ...others,
      deliveredAt: null
    },
    {
      $set: {
        deliveredAt: now
      }
    }
  );

  const result = await Message.updateMany(
    {
      ...others,
      readAt: null
    },
    {
      $set: {
        readAt: now
      }
    }
  );

  if (result.modifiedCount > 0) {
    const otherId = conversation.participants.find(
      (participant) => String(participant) !== String(userId)
    );

    const event = {
      conversationId: String(conversation._id),
      readBy: String(userId),
      at: now
    };

    emitToUser(String(otherId), "messages:read", event);

    emitToUser(String(userId), "messages:read", {
      ...event,
      unreadCount: 0
    });
  }

  return result.modifiedCount;
};
