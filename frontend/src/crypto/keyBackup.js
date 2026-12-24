import { toBase64, fromBase64, randomBytes } from "./bytes.js";

const VERSION = 1;
const KDF = "PBKDF2-SHA256";
export const DEFAULT_ITERATIONS = 600000;
const MAX_ITERATIONS = 5000000;
const MIN_PASSPHRASE_LENGTH = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const headerBytes = (iterations) =>
  encoder.encode(JSON.stringify({ v: VERSION, kdf: KDF, iterations }));

const deriveKey = async (passphrase, salt, iterations) => {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
};

export const wrapSecret = async (secret, passphrase, iterations = DEFAULT_ITERATIONS) => {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error("PASSPHRASE_TOO_SHORT");
  }

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, iterations);

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: headerBytes(iterations) },
    key,
    encoder.encode(secret)
  );

  return {
    v: VERSION,
    kdf: KDF,
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted))
  };
};

export const unwrapSecret = async (blob, passphrase) => {
  try {
    if (
      !blob ||
      blob.v !== VERSION ||
      blob.kdf !== KDF ||
      !Number.isInteger(blob.iterations) ||
      blob.iterations < 1 ||
      blob.iterations > MAX_ITERATIONS
    ) {
      throw new Error("bad blob");
    }

    const salt = fromBase64(blob.salt);
    const key = await deriveKey(passphrase, salt, blob.iterations);

    const opened = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(blob.iv), additionalData: headerBytes(blob.iterations) },
      key,
      fromBase64(blob.ciphertext)
    );

    return decoder.decode(opened);
  } catch {
    throw new Error("BACKUP_DECRYPTION_FAILED");
  }
};
