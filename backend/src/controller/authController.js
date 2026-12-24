import {
  registerUser,
  verifyCredentials,
  startSession,
  refreshSession,
  revokeSession,
  revokeAllSessions,
  listSessions,
  changePassword,
  createPasswordResetToken,
  resetPassword,
  createEmailVerificationToken,
  createResendVerificationToken,
  emailVerify,
  getProfile,
  updateProfile
} from "../service/authService.js";

import { mailIsConfigured } from "../config/mail.js";

import { queueVerificationEmail, queuePasswordResetEmail } from "../queue/emailQueue.js";

import { audit, secondFactor } from "../security/index.js";
import { ACTIONS } from "../audit/actions.js";

const isDevelopment = process.env.NODE_ENV !== "production";

const refreshCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/api/auth",
  maxAge: 7 * 24 * 60 * 60 * 1000
};

const clearRefreshCookie = (res) => {
  res.clearCookie("refreshToken", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/auth"
  });
};

export const register = async (req, res, next) => {
  try {
    const user = await registerUser(req.body);

    const { verificationToken, email } = await createEmailVerificationToken(user.id);

    let queued = false;

    try {
      queued = await queueVerificationEmail(email, verificationToken);
    } catch (queueError) {
      req.log.error(
        {
          err: queueError
        },
        "verification email failed"
      );
    }

    const response = {
      message: "User registered. Please verify your email before logging in.",
      user
    };

    if (isDevelopment && !queued) {
      response.verificationToken = verificationToken;
      response.note = "Development only: use this token with POST /api/auth/verify-email.";
    } else if (!mailIsConfigured()) {
      response.message =
        "User registered, but email delivery is not configured. Configure SMTP to send verification emails.";
    }

    return res.status(201).json(response);
  } catch (error) {
    return next(error);
  }
};

export const sendTokens = (res, tokens) => {
  res.cookie("refreshToken", tokens.refreshToken, refreshCookieOptions);

  return res.status(200).json({
    message: "Login successful",
    accessToken: tokens.accessToken
  });
};

export const login = async (req, res, next) => {
  const meta = {
    userAgent: req.get("user-agent"),
    ip: req.ip
  };

  try {
    const { email, password } = req.body;

    const user = await verifyCredentials(email, password);

    const gate = secondFactor ? await secondFactor.begin(user) : null;

    if (gate) {
      return res.status(200).json({
        message: "Second step required",
        ...gate
      });
    }

    const tokens = await startSession(user, meta);

    await audit?.tryRecord({
      actor: { id: String(user._id), role: user.role, ip: meta.ip },
      action: ACTIONS.AUTH_LOGIN,
      details: { method: "password" }
    });

    return sendTokens(res, tokens);
  } catch (error) {
    await audit?.tryRecord({
      actor: { id: null, role: null, ip: meta.ip },
      action: ACTIONS.AUTH_LOGIN,
      outcome: "failure",
      details: { method: "password", status: error.statusCode ?? 500 }
    });

    return next(error);
  }
};

export const refreshToken = async (req, res, next) => {
  try {
    const currentRefreshToken = req.cookies?.refreshToken;

    if (!currentRefreshToken) {
      return res.status(401).json({
        message: "Refresh token is required"
      });
    }

    const tokens = await refreshSession(currentRefreshToken);

    res.cookie("refreshToken", tokens.refreshToken, refreshCookieOptions);

    return res.status(200).json({
      accessToken: tokens.accessToken
    });
  } catch (error) {
    return next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    await revokeSession(req.user.userId, req.user.sid);

    clearRefreshCookie(res);

    return res.status(200).json({
      message: "Logout successful"
    });
  } catch (error) {
    return next(error);
  }
};

export const logoutAll = async (req, res, next) => {
  try {
    await revokeAllSessions(req.user.userId);

    clearRefreshCookie(res);

    return res.status(200).json({
      message: "Logged out from all devices"
    });
  } catch (error) {
    return next(error);
  }
};

export const getSessions = async (req, res, next) => {
  try {
    const sessions = await listSessions(req.user.userId, req.user.sid);

    return res.status(200).json({ sessions });
  } catch (error) {
    return next(error);
  }
};

export const deleteSession = async (req, res, next) => {
  try {
    const revoked = await revokeSession(req.user.userId, req.params.id);

    if (!revoked) {
      return res.status(404).json({
        message: "Session not found"
      });
    }

    return res.status(200).json({
      message: "Session revoked"
    });
  } catch (error) {
    return next(error);
  }
};

export const changeNewPassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        message: "Current password and new password are required"
      });
    }

    await changePassword(req.user.userId, currentPassword, newPassword);

    clearRefreshCookie(res);

    return res.status(200).json({
      message: "Password changed successfully. Please log in again."
    });
  } catch (error) {
    return next(error);
  }
};

export const forgetPassword = async (req, res, next) => {
  try {
    const { email } = req.body;

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        message: "Email is required"
      });
    }

    const resetDetails = await createPasswordResetToken(email);

    let queued = false;

    if (resetDetails) {
      try {
        queued = await queuePasswordResetEmail(resetDetails.email, resetDetails.resetToken);
      } catch (queueError) {
        req.log.error(
          {
            err: queueError
          },
          "Password reset email failed"
        );
      }
    }

    const response = {
      message: "If an account exists for that email, password reset instructions will be sent."
    };

    if (isDevelopment && resetDetails && !queued) {
      response.resetToken = resetDetails.resetToken;
      response.note = "Development only: use this token with POST /api/auth/reset-password.";
    } else if (resetDetails && !mailIsConfigured()) {
      response.message =
        "If an account exists, a reset token was created. Configure SMTP to deliver it by email.";
    }

    return res.status(200).json(response);
  } catch (error) {
    return next(error);
  }
};

export const resetUserPassword = async (req, res, next) => {
  try {
    const { resetToken, newPassword } = req.body;

    if (!resetToken || !newPassword) {
      return res.status(400).json({
        message: "Reset token and new password are required"
      });
    }

    await resetPassword(resetToken, newPassword);

    clearRefreshCookie(res);

    return res.status(200).json({
      message: "Password reset successful. Please log in again."
    });
  } catch (error) {
    return next(error);
  }
};

export const resendVerification = async (req, res, next) => {
  try {
    const { email } = req.body;

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        message: "Email is required"
      });
    }

    const details = await createResendVerificationToken(email);

    let queued = false;

    if (details) {
      try {
        queued = await queueVerificationEmail(details.email, details.verificationToken);
      } catch (queueError) {
        req.log.error(
          {
            err: queueError
          },
          "Verification email failed"
        );
      }
    }

    const response = {
      message:
        "If that account exists and is not verified yet, a new verification link will be sent."
    };

    if (isDevelopment && details && !queued) {
      response.verificationToken = details.verificationToken;
      response.note = "Development only: use this token with POST /api/auth/verify-email.";
    }

    return res.status(200).json(response);
  } catch (error) {
    return next(error);
  }
};

export const sendVerificationToken = async (req, res, next) => {
  try {
    const { verificationToken, email } = await createEmailVerificationToken(req.user.userId);

    let queued = false;

    try {
      queued = await queueVerificationEmail(email, verificationToken);
    } catch (queueError) {
      req.log.error(
        {
          err: queueError
        },
        "Verification email failed"
      );
    }

    const response = {
      message: "If verification is required, instructions will be sent to your email."
    };

    if (isDevelopment && !queued) {
      response.verificationToken = verificationToken;
    }

    return res.status(200).json(response);
  } catch (error) {
    return next(error);
  }
};

export const verifyEmail = async (req, res, next) => {
  try {
    const { verificationToken } = req.body;

    if (typeof verificationToken !== "string" || !verificationToken) {
      return res.status(400).json({
        message: "Verification token is required"
      });
    }

    await emailVerify(verificationToken);

    return res.status(200).json({
      message: "Email verification successful"
    });
  } catch (error) {
    return next(error);
  }
};

export const profile = async (req, res, next) => {
  try {
    return res.status(200).json({ user: await getProfile(req.user.userId) });
  } catch (error) {
    return next(error);
  }
};

export const saveProfile = async (req, res, next) => {
  try {
    return res.status(200).json({ user: await updateProfile(req.user.userId, req.body ?? {}) });
  } catch (error) {
    return next(error);
  }
};
