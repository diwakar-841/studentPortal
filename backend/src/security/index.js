import bcrypt from "bcrypt";
import User from "../model/userModel.js";
import AppError from "../utils/AppError.js";
import { logger } from "../config/logger.js";
import { createAuditLog } from "../audit/auditLog.js";
import { createMongoAuditStore } from "../audit/mongoStore.js";
import { audited } from "../audit/auditMiddleware.js";
import { createMfaService } from "../mfa/mfaService.js";
import { createSecretBox } from "../mfa/secretBox.js";
import { createMongoMfaStore } from "../mfa/mongoStore.js";
import { createChallengeTokens } from "../mfa/challengeToken.js";
import { buildPasskeyService } from "../webauthn/passkeys.js";
import { createNotification } from "../service/notificationService.js";
import { startSession } from "../service/authService.js";
import { createSecondFactor } from "./secondFactor.js";

const env = process.env;

export const audit = env.AUDIT_HMAC_KEY
  ? createAuditLog({ store: createMongoAuditStore(), key: env.AUDIT_HMAC_KEY, logger })
  : null;

export const mfa = env.MFA_ENCRYPTION_KEY
  ? createMfaService({
      store: createMongoMfaStore(),
      box: createSecretBox(env.MFA_ENCRYPTION_KEY),
      issuer: env.WEBAUTHN_RP_NAME ?? "Student Portal"
    })
  : null;

export const passkeys = buildPasskeyService(env);

const challenges =
  env.JWT_SECRET && env.JWT_SECRET.length >= 16
    ? createChallengeTokens({ secret: env.JWT_SECRET })
    : null;

export const notify = ({ user, type, title, body = "" }) =>
  createNotification({ user, type, title, body });

export const secondFactor = challenges
  ? createSecondFactor({
      mfa,
      passkeys,
      challenges,
      issueSession: startSession,
      loadUser: (id) => User.findById(id),
      audit,
      notify,
      logger
    })
  : null;

export const checkPassword = async (userId, password) => {
  const user = await User.findById(userId).select("+password");
  const ok =
    Boolean(user) &&
    typeof password === "string" &&
    password.length > 0 &&
    (await bcrypt.compare(password, user.password));

  if (!ok) throw new AppError("Password is incorrect", 400);
};

export const accountOf = async (userId) => (await User.findById(userId))?.email ?? String(userId);

export const userOf = async (userId) => {
  const user = await User.findById(userId);

  if (!user) throw new AppError("User not found", 404);

  return { id: String(user._id), name: user.email, displayName: user.name };
};

export const auditRoute = (options) =>
  audit ? audited(audit, options) : (req, res, next) => next();

export const requireFeature = (feature, message) => (req, res, next) =>
  feature ? next() : res.status(503).json({ message });
