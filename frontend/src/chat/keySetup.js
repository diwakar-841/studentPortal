import { ApiError } from "../api/client.js";
import { getMyBackup, publishMyKey, putMyBackup } from "../api/keys.js";
import { generateKeyPair } from "../crypto/e2ee.js";
import { addKey, backupKeyring, createKeyring, restoreKeyring } from "../crypto/keyring.js";

const MIN_PASSPHRASE = 12;

const fetchBackup = async () => {
  try {
    return (await getMyBackup()).backup;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
};

export const hasBackup = async () => (await fetchBackup()) !== null;

export const unlockOrCreate = async (passphrase) => {
  const backup = await fetchBackup();

  if (backup) {
    return { ring: await restoreKeyring(backup, passphrase), created: false };
  }

  if (passphrase.length < MIN_PASSPHRASE) throw new Error("PASSPHRASE_TOO_SHORT");

  const pair = generateKeyPair();
  const { key } = await publishMyKey(pair.publicKey);
  const ring = addKey(createKeyring(), key.id, pair);

  await putMyBackup(await backupKeyring(ring, passphrase));

  return { ring, created: true };
};
