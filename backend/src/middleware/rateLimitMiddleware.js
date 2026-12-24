import { rateLimit } from "express-rate-limit";

const loginMax = Number(process.env.LOGIN_RATE_LIMIT_MAX) || 5;
const registerMax = Number(process.env.REGISTER_RATE_LIMIT_MAX) || 10;
const keyMax = Number(process.env.KEY_RATE_LIMIT_MAX) || 10;
const secondFactorMax = Number(process.env.SECOND_FACTOR_RATE_LIMIT_MAX) || 10;
const adminReadMax = Number(process.env.ADMIN_READ_RATE_LIMIT_MAX) || 60;

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: loginMax,
  message: { message: "Too many login attempts. Please try again later" },
  standardHeaders: "draft-8",
  legacyHeaders: false
});

export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: registerMax,
  message: { message: "Too many registration attempts. Please try again later" },
  standardHeaders: "draft-8",
  legacyHeaders: false
});

export const keyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: keyMax,
  message: { message: "Too many key changes. Please try again later" },
  standardHeaders: "draft-8",
  legacyHeaders: false
});

export const secondFactorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: secondFactorMax,
  message: { message: "Too many attempts. Please try again later" },
  standardHeaders: "draft-8",
  legacyHeaders: false
});

export const adminReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: adminReadMax,
  message: { message: "Too many requests. Please slow down" },
  standardHeaders: "draft-8",
  legacyHeaders: false
});
