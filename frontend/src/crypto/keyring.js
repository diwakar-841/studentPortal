import { wrapSecret, unwrapSecret } from "./keyBackup.js";

export const createKeyring = () => ({ v: 1, activeKeyId: null, keys: {} });

export const addKey = (ring, keyId, pair, { makeActive = true } = {}) => {
  if (typeof keyId !== "string" || !keyId) throw new Error("INVALID_KEYRING");

  ring.keys[keyId] = { publicKey: pair.publicKey, secretKey: pair.secretKey };

  if (makeActive) ring.activeKeyId = keyId;

  return ring;
};

export const getSecretKey = (ring, keyId) =>
  Object.hasOwn(ring.keys, keyId) ? ring.keys[keyId].secretKey : null;

export const getActiveKey = (ring) => {
  const secretKey = ring.activeKeyId ? getSecretKey(ring, ring.activeKeyId) : null;

  if (!secretKey) throw new Error("NO_ACTIVE_KEY");

  return { id: ring.activeKeyId, ...ring.keys[ring.activeKeyId] };
};

export const serializeKeyring = (ring) => JSON.stringify(ring);

export const parseKeyring = (text) => {
  let ring;

  try {
    ring = JSON.parse(text);
  } catch {
    throw new Error("INVALID_KEYRING");
  }

  const valid =
    ring &&
    ring.v === 1 &&
    typeof ring.keys === "object" &&
    ring.keys !== null &&
    (ring.activeKeyId === null || typeof ring.activeKeyId === "string") &&
    Object.values(ring.keys).every(
      (entry) => typeof entry?.publicKey === "string" && typeof entry?.secretKey === "string"
    ) &&
    (ring.activeKeyId === null || Object.hasOwn(ring.keys, ring.activeKeyId));

  if (!valid) throw new Error("INVALID_KEYRING");

  return ring;
};

export const backupKeyring = (ring, passphrase) => wrapSecret(serializeKeyring(ring), passphrase);

export const restoreKeyring = async (blob, passphrase) =>
  parseKeyring(await unwrapSecret(blob, passphrase));
