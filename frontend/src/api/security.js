import { api } from "./client.js";

export const mfaStatus = () => api("/api/auth/mfa");
export const mfaSetup = () => api("/api/auth/mfa/setup", { method: "POST" });
export const mfaConfirm = (code) =>
  api("/api/auth/mfa/confirm", { method: "POST", body: { code } });
export const mfaDisable = (password, code) =>
  api("/api/auth/mfa/disable", { method: "POST", body: { password, code } });
export const mfaNewCodes = (password, code) =>
  api("/api/auth/mfa/recovery-codes", { method: "POST", body: { password, code } });

export const passkeyList = () => api("/api/auth/passkeys");
export const passkeyRegisterOptions = () =>
  api("/api/auth/passkeys/register/options", { method: "POST" });
export const passkeyRegisterVerify = (response, name) =>
  api("/api/auth/passkeys/register/verify", { method: "POST", body: { response, name } });
export const passkeyRename = (id, name) =>
  api(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: "PATCH", body: { name } });
export const passkeyRemove = (id, password) =>
  api(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE", body: { password } });
