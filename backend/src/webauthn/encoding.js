import { WebAuthnError } from "./errors.js";

export const toB64u = (buffer) => Buffer.from(buffer).toString("base64url");

export const fromB64u = (value, { maxBytes = 16384 } = {}) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) {
    throw new WebAuthnError("BAD_ENCODING");
  }

  if (value.length > Math.ceil((maxBytes * 4) / 3)) throw new WebAuthnError("TOO_LARGE");

  return Buffer.from(value, "base64url");
};
