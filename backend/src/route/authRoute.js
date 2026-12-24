import express from "express";
import {
  register,
  profile,
  saveProfile,
  login,
  refreshToken,
  logout,
  changeNewPassword,
  forgetPassword,
  resetUserPassword,
  sendVerificationToken,
  resendVerification,
  verifyEmail,
  logoutAll,
  getSessions,
  deleteSession,
  sendTokens
} from "../controller/authController.js";
import { createSecondFactorController } from "../controller/secondFactorController.js";
import { secondFactor, auditRoute, requireFeature } from "../security/index.js";
import { ACTIONS } from "../audit/actions.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import {
  loginLimiter,
  registerLimiter,
  secondFactorLimiter
} from "../middleware/rateLimitMiddleware.js";
import { validateLogin, validateRegistration } from "../middleware/validateMiddleware.js";

const router = express.Router();

router.post("/register", registerLimiter, validateRegistration, register);
router.post("/login", loginLimiter, validateLogin, login);
router.post("/refresh", refreshToken);
router.post("/logout", authMiddleware, auditRoute({ action: ACTIONS.AUTH_LOGOUT }), logout);
router.post(
  "/change-password",
  authMiddleware,
  auditRoute({ action: ACTIONS.AUTH_PASSWORD_CHANGED }),
  changeNewPassword
);
router.post("/forget-password", forgetPassword);
router.post("/reset-password", resetUserPassword);
router.post("/resend-verification", registerLimiter, resendVerification);
router.post("/send-verification", authMiddleware, sendVerificationToken);
router.post("/verify-email", verifyEmail);
router.post("/logout-all", authMiddleware, logoutAll);
router.get("/sessions", authMiddleware, getSessions);
router.get("/profile", authMiddleware, profile);
router.patch("/profile", authMiddleware, saveProfile);
router.delete("/sessions/:id", authMiddleware, deleteSession);

const second = secondFactor ? createSecondFactorController({ secondFactor, sendTokens }) : null;
const needSecondFactor = requireFeature(second, "Second-step sign-in is not configured");

router.post("/login/mfa", secondFactorLimiter, needSecondFactor, (req, res, next) =>
  second.loginMfa(req, res, next)
);
router.post("/login/passkey/options", secondFactorLimiter, needSecondFactor, (req, res, next) =>
  second.loginPasskeyOptions(req, res, next)
);
router.post("/login/passkey", secondFactorLimiter, needSecondFactor, (req, res, next) =>
  second.loginPasskey(req, res, next)
);
router.post("/passkey-login/options", secondFactorLimiter, needSecondFactor, (req, res, next) =>
  second.passwordlessOptions(req, res, next)
);
router.post("/passkey-login", secondFactorLimiter, needSecondFactor, (req, res, next) =>
  second.passwordlessLogin(req, res, next)
);

export default router;
