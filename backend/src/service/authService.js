import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import mongoose from "mongoose";

import User from "../model/userModel.js";
import Session from "../model/sessionModel.js";
import AppError from "../utils/AppError.js";
import { hashToken } from "../utils/hashToken.js";
import { logger } from "../config/logger.js";
import { isValidPassword } from "../utils/password.js";
import { disconnectSession, disconnectUser } from "../config/socket.js";
import { createNotification } from "./notificationService.js";

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_TIME_MS = 15 * 60 * 1000;

const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

const registerFailedLogin = async (userId) => {
  const user = await User.findOneAndUpdate(
    { _id: userId },
    { $inc: { failedLoginAttempts: 1 } },
    { returnDocument: "after" }
  ).select("+failedLoginAttempts");

  if (!user) {
    return;
  }

  if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
    const lockUntil = new Date(Date.now() + LOCK_TIME_MS);

    await User.updateOne(
      { _id: userId },
      {
        $set: { lockUntil, failedLoginAttempts: 0 }
      }
    );

    logger.warn(
      {
        event: "account_locked",
        user: userId.toString()
      },
      "Account locked after repeated failed logins"
    );
  }
};

const signAccessToken = (user, sessionId) =>
  jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      sid: sessionId.toString(),
      ...(user.mustChangePassword ? { mcp: true } : {})
    },
    process.env.JWT_SECRET,
    {
      expiresIn: "15m",
      algorithm: "HS256"
    }
  );

const signRefreshToken = (userId, sessionId) =>
  jwt.sign(
    {
      userId: userId.toString(),
      sid: sessionId.toString(),
      jti: crypto.randomUUID()
    },
    process.env.JWT_REFRESH_SECRET,
    {
      expiresIn: "7d",
      algorithm: "HS256"
    }
  );

export const refreshSession = async (presentedToken) => {
  let decoded;

  try {
    decoded = jwt.verify(presentedToken, process.env.JWT_REFRESH_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw new AppError("Invalid or expired refresh token", 401);
  }

  if (typeof decoded === "string" || !decoded.userId || !decoded.sid || !decoded.jti) {
    throw new AppError("Invalid or expired refresh token", 401);
  }

  const newToken = signRefreshToken(decoded.userId, decoded.sid);

  const session = await Session.findOneAndUpdate(
    {
      _id: decoded.sid,
      user: decoded.userId,
      tokenHash: hashToken(presentedToken),
      revokedAt: null,
      expiresAt: { $gt: new Date() }
    },
    {
      $set: {
        tokenHash: hashToken(newToken),
        lastUsedAt: new Date()
      }
    },
    {
      returnDocument: "after"
    }
  );

  if (!session) {
    logger.warn(
      {
        event: "refresh_token_reuse",
        sessionId: decoded.sid,
        userId: decoded.userId
      },
      "Invalid refresh token or possible token reuse detected"
    );

    await Session.updateOne(
      {
        _id: decoded.sid,
        user: decoded.userId,
        revokedAt: null
      },
      {
        $set: {
          revokedAt: new Date()
        }
      }
    );

    throw new AppError("Invalid or expired refresh token", 401);
  }

  const user = await User.findById(session.user);

  if (!user || !user.emailVerified) {
    await Session.updateOne(
      {
        _id: session._id,
        revokedAt: null
      },
      {
        $set: {
          revokedAt: new Date()
        }
      }
    );

    throw new AppError("Invalid or expired refresh token", 401);
  }

  return {
    accessToken: signAccessToken(user, session._id),
    refreshToken: newToken
  };
};

const safeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  department: user.department ?? null,
  school: user.school ?? null,
  personalEmail: user.personalEmail ?? null,
  mustChangePassword: Boolean(user.mustChangePassword),
  emailVerified: user.emailVerified,
  createdAt: user.createdAt
});

export const DEPARTMENTS = ["BSC", "BCA", "BTECH"];

export const normalizeDepartment = (value) => {
  if (value === undefined || value === null || value === "") return null;

  const upper = typeof value === "string" ? value.trim().toUpperCase() : "";

  if (!DEPARTMENTS.includes(upper)) {
    throw new AppError("Department must be BSC, BCA or BTECH", 400);
  }

  return upper;
};

export const getProfile = async (userId) => {
  const user = await User.findById(userId);

  if (!user) throw new AppError("User not found", 404);

  return safeUser(user);
};

export const updateProfile = async (userId, { department }) => {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { department: normalizeDepartment(department) } },
    { returnDocument: "after" }
  );

  if (!user) throw new AppError("User not found", 404);

  return safeUser(user);
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cleanEmail = (value, label) => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";

  if (!EMAIL_PATTERN.test(email)) {
    throw new AppError(`A valid ${label} is required`, 400);
  }

  return email;
};

export const createAccount = async ({
  name,
  email,
  personalEmail,
  role = "user",
  department,
  school,
  password
}) => {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
    throw new AppError("Name is required", 400);
  }

  const collegeEmail = cleanEmail(email, "college email");
  const contactEmail = cleanEmail(personalEmail, "personal email");

  const domain = (process.env.COLLEGE_EMAIL_DOMAIN || "").trim().toLowerCase().replace(/^@/, "");

  if (domain && !collegeEmail.endsWith(`@${domain}`)) {
    throw new AppError(`College email must end with @${domain}`, 400);
  }

  if (collegeEmail === contactEmail) {
    throw new AppError("Personal email must be different from the college email", 400);
  }

  if (!["user", "teacher"].includes(role)) {
    throw new AppError("Role must be student or teacher", 400);
  }

  if (!isValidPassword(password)) {
    throw new AppError("Password must be between 8 and 72 characters", 400);
  }

  const schoolName =
    typeof school === "string" && school.trim() ? school.trim().slice(0, 100) : null;

  const normalizedDepartment = normalizeDepartment(department);

  if (await User.exists({ email: collegeEmail })) {
    throw new AppError("An account with this college email already exists", 409);
  }

  const user = await User.create({
    name: name.trim(),
    email: collegeEmail,
    personalEmail: contactEmail,
    password: await bcrypt.hash(password, 10),
    role,
    department: normalizedDepartment,
    school: schoolName,
    emailVerified: true,
    mustChangePassword: true
  });

  return safeUser(user);
};

export const verifyCredentials = async (email, password) => {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  const submittedPassword = typeof password === "string" ? password : "";

  const user = await User.findOne({
    email: normalizedEmail
  }).select("+password +failedLoginAttempts +lockUntil");

  const isLocked = Boolean(user?.lockUntil && user.lockUntil > new Date());

  const passwordMatch = await bcrypt.compare(submittedPassword, user?.password ?? DUMMY_HASH);

  if (!user || isLocked || !passwordMatch) {
    if (user && !isLocked) {
      await registerFailedLogin(user._id);
    }

    throw new AppError("Invalid email or password", 401);
  }

  if (!user.emailVerified) {
    throw new AppError("Please verify your email before logging in", 403);
  }

  if (user.failedLoginAttempts > 0 || user.lockUntil) {
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          failedLoginAttempts: 0,
          lockUntil: null
        }
      }
    );
  }

  return user;
};

export const startSession = async (user, meta = {}) => {
  const sessionId = new mongoose.Types.ObjectId();

  const refreshToken = signRefreshToken(user._id, sessionId);

  await Session.create({
    _id: sessionId,
    user: user._id,
    tokenHash: hashToken(refreshToken),
    userAgent: meta.userAgent,
    ip: meta.ip,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS)
  });

  const otherSession = await Session.exists({
    user: user._id,
    _id: { $ne: sessionId },
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  });

  if (otherSession) {
    createNotification({
      user: user._id,
      type: "new_login",
      title: "new sign-in to your account",
      body: meta.userAgent ? `Device: ${String(meta.userAgent).slice(0, 100)}` : "",
      data: { sessionId: String(sessionId), ip: meta.ip }
    }).catch((error) => logger.warn({ err: error }, "Could not create login Notification"));
  }

  return {
    accessToken: signAccessToken(user, sessionId),
    refreshToken
  };
};

export const loginUser = async (email, password, meta = {}) =>
  startSession(await verifyCredentials(email, password), meta);

export const changePassword = async (userId, currentPassword, newPassword) => {
  if (!isValidPassword(newPassword)) {
    throw new AppError("New password must be between 8 and 72 characters", 400);
  }

  const user = await User.findById(userId).select("+password");

  if (!user) {
    throw new AppError("User not found", 404);
  }

  const passwordMatch = await bcrypt.compare(
    typeof currentPassword === "string" ? currentPassword : "",
    user.password
  );

  if (!passwordMatch) {
    throw new AppError("Current password is incorrect", 400);
  }

  user.password = await bcrypt.hash(newPassword, 10);
  user.mustChangePassword = false;

  await user.save({ validateBeforeSave: false });

  await revokeAllSessions(user._id);

  createNotification({
    user: user._id,
    type: "password_changed",
    title: "Your password was changed",
    body: "If this was not you, reset your password immediately"
  }).catch((error) => logger.warn({ err: error }, "Could not send password change notification"));

  return true;
};

export const createPasswordResetToken = async (email) => {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  const user = await User.findOne({
    email: normalizedEmail
  }).select("+resetPasswordToken +resetPasswordTokenExpires");

  if (!user) {
    return null;
  }

  const resetToken = crypto.randomBytes(32).toString("hex");

  user.resetPasswordToken = hashToken(resetToken);

  user.resetPasswordTokenExpires = new Date(Date.now() + 15 * 60 * 1000);

  await user.save({ validateBeforeSave: false });

  return {
    resetToken,
    email: user.personalEmail || user.email
  };
};

export const resetPassword = async (resetToken, newPassword) => {
  if (!isValidPassword(newPassword)) {
    throw new AppError("Password must be between 8 and 72 characters", 400);
  }

  if (typeof resetToken !== "string" || !resetToken) {
    throw new AppError("Invalid or expired reset token", 400);
  }

  const user = await User.findOne({
    resetPasswordToken: hashToken(resetToken),
    resetPasswordTokenExpires: { $gt: new Date() }
  }).select("+password +resetPasswordToken +resetPasswordTokenExpires");

  if (!user) {
    throw new AppError("Invalid or expired reset token", 400);
  }

  user.password = await bcrypt.hash(newPassword, 10);
  user.mustChangePassword = false;
  user.resetPasswordToken = null;
  user.resetPasswordTokenExpires = null;

  await user.save({ validateBeforeSave: false });

  await revokeAllSessions(user._id);

  return true;
};

export const createEmailVerificationToken = async (userId) => {
  const user = await User.findById(userId).select(
    "+emailVerificationToken +emailVerificationTokenExpires"
  );

  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.emailVerified) {
    throw new AppError("Email is already verified", 400);
  }

  const verificationToken = crypto.randomBytes(32).toString("hex");

  user.emailVerificationToken = hashToken(verificationToken);

  user.emailVerificationTokenExpires = new Date(Date.now() + 15 * 60 * 1000);

  await user.save({ validateBeforeSave: false });

  return {
    verificationToken,
    email: user.email
  };
};

export const createResendVerificationToken = async (email) => {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  const user = await User.findOne({ email: normalizedEmail }).select("_id emailVerified");

  if (!user || user.emailVerified) {
    return null;
  }

  return createEmailVerificationToken(user._id);
};

export const emailVerify = async (verificationToken) => {
  if (typeof verificationToken !== "string" || !verificationToken) {
    throw new AppError("Invalid or expired verification token", 400);
  }

  const user = await User.findOne({
    emailVerificationToken: hashToken(verificationToken),
    emailVerificationTokenExpires: { $gt: new Date() }
  }).select("+emailVerificationToken +emailVerificationTokenExpires");

  if (!user) {
    throw new AppError("Invalid or expired verification token", 400);
  }

  user.emailVerified = true;
  user.emailVerificationToken = null;
  user.emailVerificationTokenExpires = null;

  await user.save({ validateBeforeSave: false });

  return true;
};

export const revokeAllSessions = async (userId) => {
  await Session.updateMany(
    {
      user: userId,
      revokedAt: null
    },
    {
      $set: {
        revokedAt: new Date()
      }
    }
  );
  disconnectUser(userId.toString());
};

export const listSessions = async (userId, currentSessionId) => {
  const sessions = await Session.find({
    user: userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  })
    .sort({ lastUsedAt: -1 })
    .select("userAgent ip lastUsedAt createdAt")
    .lean();

  return sessions.map((session) => ({
    ...session,
    isCurrent: session._id.toString() === String(currentSessionId)
  }));
};

export const revokeSession = async (userId, sessionId) => {
  if (!mongoose.isValidObjectId(sessionId)) {
    return false;
  }

  const result = await Session.updateOne(
    {
      _id: sessionId,
      user: userId,
      revokedAt: null
    },
    {
      $set: {
        revokedAt: new Date()
      }
    }
  );
  const revoked = result.matchedCount > 0;

  if (revoked) {
    disconnectSession(String(sessionId));
  }

  return revoked;
};
