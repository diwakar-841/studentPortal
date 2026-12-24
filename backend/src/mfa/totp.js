import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const base32Encode = (bytes) => {
  let bits = 0;
  let value = 0;
  let out = "";

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }

    value &= (1 << bits) - 1;
  }

  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];

  return out;
};

export const base32Decode = (text) => {
  const clean = String(text).toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");

  let bits = 0;
  let value = 0;
  const out = [];

  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new Error("INVALID_BASE32");

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }

  return Buffer.from(out);
};

export const generateSecret = () => base32Encode(randomBytes(20));

export const hotp = (secretBytes, counter, digits = 6) => {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));

  const hmac = createHmac("sha1", secretBytes).update(message).digest();

  const offset = hmac[19] & 0x0f;
  const number =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];

  return String(number % 10 ** digits).padStart(digits, "0");
};

export const stepAt = (timeMs, stepSeconds = 30) => Math.floor(timeMs / 1000 / stepSeconds);

export const totpAt = (secret, timeMs, { step = 30, digits = 6 } = {}) =>
  hotp(base32Decode(secret), stepAt(timeMs, step), digits);

const sameText = (a, b) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  return left.length === right.length && timingSafeEqual(left, right);
};

export const verifyTotp = (
  secret,
  input,
  { now = Date.now(), step = 30, digits = 6, window = 1, lastUsedStep = -1 } = {}
) => {
  const code = String(input ?? "").replace(/\s/g, "");

  if (!new RegExp(`^\\d{${digits}}$`).test(code)) return { ok: false };

  const secretBytes = base32Decode(secret);
  const current = stepAt(now, step);

  let matched = null;

  for (let offset = -window; offset <= window; offset += 1) {
    const counter = current + offset;

    if (counter <= lastUsedStep || counter < 0) continue;

    if (sameText(hotp(secretBytes, counter, digits), code)) {
      matched = counter;
    }
  }

  return matched === null ? { ok: false } : { ok: true, step: matched };
};

export const otpauthUrl = ({ issuer, account, secret }) => {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;

  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
};
