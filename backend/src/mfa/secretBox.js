import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const b64 = (buffer) => Buffer.from(buffer).toString("base64url");

export const createSecretBox = (base64Key) => {
  const key = Buffer.from(String(base64Key ?? ""), "base64");

  if (key.length !== 32) {
    throw new Error("MFA_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  }

  return {
    encrypt(plaintext, context) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(context));

      const sealed = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);

      return `v1.${b64(iv)}.${b64(cipher.getAuthTag())}.${b64(sealed)}`;
    },

    decrypt(value, context) {
      try {
        const [version, iv, tag, sealed] = String(value).split(".");

        if (version !== "v1") throw new Error("bad version");

        const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));

        decipher.setAAD(Buffer.from(context));
        decipher.setAuthTag(Buffer.from(tag, "base64url"));

        return Buffer.concat([
          decipher.update(Buffer.from(sealed, "base64url")),
          decipher.final()
        ]).toString("utf8");
      } catch {
        throw new Error("DECRYPTION_FAILED");
      }
    },

    keyedHash(label, value) {
      const subkey = createHmac("sha256", key).update(`subkey:${label}`).digest();

      return createHmac("sha256", subkey).update(value).digest("hex");
    }
  };
};
