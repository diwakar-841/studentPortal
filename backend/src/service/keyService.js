import bcrypt from "bcrypt";
import UserKey from "../model/userKeyModel.js";
import KeyBackup from "../model/keyBackupModel.js";
import Conversation from "../model/conversationModel.js";
import User from "../model/userModel.js";
import AppError from "../utils/AppError.js";
import { logger } from "../config/logger.js";
import { emitToUser } from "../config/socket.js";
import { createNotification } from "./notificationService.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;

const PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const MIN_ITERATIONS = 300000;
const MAX_ITERATIONS = 5000000;

const toView = (key) => ({
  id: key._id,
  userId: key.user,
  publicKey: key.publicKey,
  active: key.active,
  createdAt: key.createdAt,
  retiredAt: key.retiredAt ?? null
});
const assertValidKey = (publicKey) => {
  if (
    typeof publicKey !== "string" ||
    !PUBLIC_KEY.test(publicKey) ||
    Buffer.from(publicKey, "base64").length !== 32
  ) {
    throw new AppError("publicKey must be a base64 encoded 32-byte key", 400);
  }
};

export const publishKey = async (userId, publicKey) => {
  assertValidKey(publicKey);

  const existing = await UserKey.findOne({ user: userId, active: true });

  if (existing) {
    if (existing.publicKey === publicKey) {
      return { key: toView(existing), created: false };
    }

    logger.warn({ userId }, "Attempt to publish a different key without rotating");
    throw new AppError("A key is already published for this account", 409);
  }

  try {
    const key = await UserKey.create({ user: userId, publicKey, active: true });
    return { key: toView(key), created: true };
  } catch (error) {
    if (error.code !== 11000) throw error;

    const winner = await UserKey.findOne({ user: userId, active: true });

    if (winner && winner.publicKey === publicKey) {
      return { key: toView(winner), created: false };
    }

    throw new AppError("A key is already published for this account", 409);
  }
};

const assertCanLookUp = async (requester, targetUserId) => {
  if (typeof targetUserId !== "string" || !OBJECT_ID.test(targetUserId)) {
    throw new AppError("userId must be a valid id", 400);
  }

  const target = await User.findOne({ _id: targetUserId, emailVerified: true })
    .select("role")
    .lean();

  if (!target) {
    throw new AppError("User not found", 404);
  }

  if (requester.role !== "admin" && target.role !== "admin") {
    throw new AppError("You cannot look up this user's key", 403);
  }
};

export const getPublicKey = async (requester, targetUserId) => {
  await assertCanLookUp(requester, targetUserId);

  const key = await UserKey.findOne({ user: targetUserId, active: true });

  if (!key) {
    throw new AppError("This user has not set up encryption yet", 404);
  }

  return toView(key);
};

export const getKeyHistory = async (requester, targetUserId) => {
  await assertCanLookUp(requester, targetUserId);

  const keys = await UserKey.find({ user: targetUserId }).sort({ createdAt: -1, _id: -1 });

  return keys.map(toView);
};

const tellCounterparts = async (userId, publicKey) => {
  const conversations = await Conversation.find({ participants: userId })
    .select("participants")
    .lean();

  const others = new Set();

  for (const conversation of conversations) {
    for (const participant of conversation.participants) {
      if (String(participant) !== String(userId)) others.add(String(participant));
    }
  }

  for (const other of others) {
    emitToUser(other, "key:changed", { userId: String(userId), publicKey });
  }
};

export const rotateKey = async (userId, { publicKey, password }) => {
  assertValidKey(publicKey);

  const user = await User.findById(userId).select("+password");

  if (!user || typeof password !== "string" || !(await bcrypt.compare(password, user.password))) {
    throw new AppError("Incorrect password", 401);
  }

  const current = await UserKey.findOne({ user: userId, active: true });

  if (!current) {
    throw new AppError("Publish a key before rotating it", 404);
  }

  if (current.publicKey === publicKey) {
    throw new AppError("That is already your active key", 409);
  }

  if (await UserKey.exists({ user: userId, publicKey })) {
    throw new AppError("A retired key cannot be used again", 409);
  }

  const retired = await UserKey.findOneAndUpdate(
    { _id: current._id, active: true },
    { $set: { active: false, retiredAt: new Date() } },
    { returnDocument: "after" }
  );

  if (!retired) {
    throw new AppError("Your key was changed by another request", 409);
  }

  let created;

  try {
    created = await UserKey.create({ user: userId, publicKey, active: true });
  } catch (error) {
    await UserKey.updateOne({ _id: current._id }, { $set: { active: true, retiredAt: null } });

    if (error.code === 11000) {
      throw new AppError("Your key was changed by another request", 409);
    }

    throw error;
  }

  try {
    await createNotification({
      user: userId,
      type: "key_changed",
      title: "Your encryption key was changed",
      body: "If this was not you, change your password now.",
      data: { publicKey }
    });

    await tellCounterparts(userId, publicKey);
  } catch (error) {
    logger.error({ err: error, userId }, "Could not announce key rotation");
  }

  return { key: toView(created), previous: toView(retired) };
};

const assertBase64Length = (value, bytes, field) => {
  if (
    typeof value !== "string" ||
    !BASE64.test(value) ||
    Buffer.from(value, "base64").length !== bytes
  ) {
    throw new AppError(`${field} is invalid`, 400);
  }
};

const assertValidBackup = (blob) => {
  if (!blob || typeof blob !== "object") {
    throw new AppError("backup is required", 400);
  }

  if (blob.v !== 1 || blob.kdf !== "PBKDF2-SHA256") {
    throw new AppError("Unsupported backup format", 400);
  }

  if (
    !Number.isInteger(blob.iterations) ||
    blob.iterations < MIN_ITERATIONS ||
    blob.iterations > MAX_ITERATIONS
  ) {
    throw new AppError("iterations is out of range", 400);
  }

  assertBase64Length(blob.salt, 16, "salt");
  assertBase64Length(blob.iv, 12, "iv");

  if (
    typeof blob.ciphertext !== "string" ||
    !BASE64.test(blob.ciphertext) ||
    blob.ciphertext.length > 4096 ||
    Buffer.from(blob.ciphertext, "base64").length < 17
  ) {
    throw new AppError("ciphertext is invalid", 400);
  }
};

const toBackupView = (doc) => ({
  v: doc.v,
  kdf: doc.kdf,
  iterations: doc.iterations,
  salt: doc.salt,
  iv: doc.iv,
  ciphertext: doc.ciphertext,
  updatedAt: doc.updatedAt
});

export const saveBackup = async (userId, blob) => {
  assertValidBackup(blob);

  if (!(await UserKey.exists({ user: userId, active: true }))) {
    throw new AppError("Publish a key before backing it up", 409);
  }

  const { v, kdf, iterations, salt, iv, ciphertext } = blob;

  const doc = await KeyBackup.findOneAndUpdate(
    { user: userId },
    { $set: { v, kdf, iterations, salt, iv, ciphertext } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );

  return toBackupView(doc);
};

export const getBackup = async (userId) => {
  const doc = await KeyBackup.findOne({ user: userId });

  if (!doc) {
    throw new AppError("No backup found", 404);
  }

  return toBackupView(doc);
};
