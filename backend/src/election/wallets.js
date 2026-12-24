import { createHmac } from "node:crypto";

export const privateKeyForUser = (secret, userId) =>
  `0x${createHmac("sha256", secret).update(`election-wallet:${userId}`).digest("hex")}`;
