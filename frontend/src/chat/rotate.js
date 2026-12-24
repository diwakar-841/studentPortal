import { getMyBackup, putMyBackup, rotateMyKey } from "../api/keys.js";
import { generateKeyPair } from "../crypto/e2ee.js";
import { addKey, backupKeyring, restoreKeyring } from "../crypto/keyring.js";

const MIN_PASSPHRASE = 12;

const defaults = {
  getMyBackup,
  putMyBackup,
  rotateMyKey,
  generateKeyPair,
  restoreKeyring,
  backupKeyring
};

export const rotateKeys = async ({ ring, password, passphrase }, deps = defaults) => {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error("PASSPHRASE_TOO_SHORT");

  const { backup } = await deps.getMyBackup();
  await deps.restoreKeyring(backup, passphrase);

  const pair = deps.generateKeyPair();
  const { key } = await deps.rotateMyKey(pair.publicKey, password);

  return addKey(structuredClone(ring), key.id, pair, { makeActive: true });
};

export const saveBackup = async (ring, passphrase, deps = defaults) => {
  await deps.putMyBackup(await deps.backupKeyring(ring, passphrase));
};
