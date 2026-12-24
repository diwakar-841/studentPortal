import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const SHAPE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

export const CODE_COUNT = 10;

export const generateRecoveryCode = () => {
  const bytes = randomBytes(10);
  let raw = "";

  for (const byte of bytes) raw += ALPHABET[byte & 31];

  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
};

export const generateRecoveryCodes = (count = CODE_COUNT) => {
  const codes = new Set();

  while (codes.size < count) {
    codes.add(generateRecoveryCode());
  }

  return [...codes];
};

export const normalizeRecoveryCode = (input) =>
  String(input ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");

export const looksLikeRecoveryCode = (input) => SHAPE.test(normalizeRecoveryCode(input));
