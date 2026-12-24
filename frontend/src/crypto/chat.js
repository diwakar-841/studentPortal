import { encryptMessage, decryptMessage } from "./e2ee.js";
import { getSecretKey } from "./keyring.js";

export const sealMessage = (plaintext, myKey, theirKey) => ({
  ...encryptMessage(plaintext, theirKey.publicKey, myKey.secretKey),
  senderKeyId: myKey.id,
  recipientKeyId: theirKey.id
});

export const createKeyDirectory = (fetchHistory) => {
  const known = new Map();
  const loaded = new Set();

  const load = async (userId) => {
    for (const key of await fetchHistory(userId)) known.set(String(key.id), key.publicKey);
    loaded.add(String(userId));
  };

  return {
    async getPublicKey(userId, keyId) {
      const id = String(keyId);

      if (!known.has(id)) await load(userId);

      return known.get(id) ?? null;
    },

    forget(userId) {
      loaded.delete(String(userId));
    }
  };
};

export const openMessage = async (message, myUserId, ring, directory) => {
  const iAmSender = String(message.senderId) === String(myUserId);

  const myKeyId = iAmSender ? message.senderKeyId : message.recipientKeyId;
  const theirKeyId = iAmSender ? message.recipientKeyId : message.senderKeyId;
  const theirUserId = iAmSender ? message.recipientId : message.senderId;

  const mySecret = getSecretKey(ring, String(myKeyId));

  if (!mySecret) return { ok: false, reason: "MISSING_SECRET_KEY" };

  const theirPublic = await directory.getPublicKey(theirUserId, theirKeyId);

  if (!theirPublic) return { ok: false, reason: "UNKNOWN_PEER_KEY" };

  try {
    const text = decryptMessage(
      { ciphertext: message.ciphertext, nonce: message.nonce },
      theirPublic,
      mySecret
    );

    return { ok: true, text };
  } catch {
    return { ok: false, reason: "DECRYPTION_FAILED" };
  }
};
