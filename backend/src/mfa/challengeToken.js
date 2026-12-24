import { createHmac, timingSafeEqual } from "node:crypto";

const b64 = (buffer) => Buffer.from(buffer).toString("base64url");

export const createChallengeTokens = ({ secret, ttlMs = 5 * 60 * 1000, now = Date.now }) => {
  if (typeof secret !== "string" || secret.length < 16) {
    throw new Error("secret must be a string of at least 16 characters");
  }

  const key = createHmac("sha256", secret).update("mfa-challenge:v1").digest();

  const sign = (payload) => createHmac("sha256", key).update(payload).digest();

  return {
    create(userId) {
      const payload = b64(
        JSON.stringify({
          sub: String(userId),
          exp: now() + ttlMs
        })
      );

      return `mfa1.${payload}.${b64(sign(payload))}`;
    },

    verify(token) {
      if (typeof token !== "string") return null;

      const parts = token.split(".");

      if (parts.length !== 3 || parts[0] !== "mfa1") return null;

      const expected = sign(parts[1]);
      const given = Buffer.from(parts[2], "base64url");

      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return null;
      }

      try {
        const { sub, exp } = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));

        return typeof sub === "string" && Number.isSafeInteger(exp) && exp > now() ? sub : null;
      } catch {
        return null;
      }
    }
  };
};
