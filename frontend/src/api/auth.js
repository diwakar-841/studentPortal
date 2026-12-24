import { api, setAccessToken } from "./client.js";
import { supported, getPasskeyAnswer } from "./webauthn.js";

export const login = async (email, password) => {
  const data = await api("/api/auth/login", {
    method: "POST",
    body: { email, password },
    auth: false
  });

  if (data.mfaRequired)
    return { step: "mfa", challengeToken: data.challengeToken, methods: data.methods };

  setAccessToken(data.accessToken);
  return { step: "done" };
};

export const verifyMfa = async (challengeToken, code) => {
  const data = await api("/api/auth/login/mfa", {
    method: "POST",
    body: { challengeToken, code },
    auth: false
  });

  setAccessToken(data.accessToken);
};

export const logout = async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } finally {
    setAccessToken(null);
  }
};

export const verifyWithPasskey = async (challengeToken) => {
  const { options } = await api("/api/auth/login/passkey/options", {
    method: "POST",
    body: { challengeToken },
    auth: false
  });
  const response = await getPasskeyAnswer(options);
  const data = await api("/api/auth/login/passkey", {
    method: "POST",
    body: { challengeToken, response },
    auth: false
  });
  setAccessToken(data.accessToken);
};

export const loginWithPasskey = async () => {
  const { options } = await api("/api/auth/passkey-login/options", { method: "POST", auth: false });
  const response = await getPasskeyAnswer(options);
  const data = await api("/api/auth/passkey-login", {
    method: "POST",
    body: { response },
    auth: false
  });
  setAccessToken(data.accessToken);
};

export const register = (name, email, password, department) =>
  api("/api/auth/register", {
    method: "POST",
    body: { name, email, password, department: department || undefined },
    auth: false
  });

export const verifyEmail = (verificationToken) =>
  api("/api/auth/verify-email", { method: "POST", body: { verificationToken }, auth: false });

export const forgotPassword = (email) =>
  api("/api/auth/forget-password", { method: "POST", body: { email }, auth: false });

export const resetPassword = (resetToken, newPassword) =>
  api("/api/auth/reset-password", {
    method: "POST",
    body: { resetToken, newPassword },
    auth: false
  });

export const passkeysAvailable = supported;

export const resendVerification = (email) =>
  api("/api/auth/resend-verification", { method: "POST", body: { email }, auth: false });
