import { getCurrentKey } from "../api/keys.js";
import { getActiveKey } from "../crypto/keyring.js";
import { checkPinnedKey, safetyNumber } from "../crypto/keySafety.js";

export const inspectPeer = async ({ peerId, ring, store }) => {
  try {
    const { key } = await getCurrentKey(peerId);
    const result = checkPinnedKey(store, peerId, key.publicKey);
    const number = await safetyNumber(getActiveKey(ring).publicKey, key.publicKey);

    return {
      state: result.status === "changed" ? "changed" : "ok",
      publicKey: key.publicKey,
      number
    };
  } catch (error) {
    return { state: "error", message: error.message };
  }
};
