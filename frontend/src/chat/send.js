import { getCurrentKey } from "../api/keys.js";
import { sealMessage } from "../crypto/chat.js";
import { getActiveKey } from "../crypto/keyring.js";

const emitAck = (socket, event, data, ms = 8000) =>
  new Promise((resolve) => {
    socket.timeout(ms).emit(event, data, (error, response) => {
      resolve(
        error ? { ok: false, error: "TIMEOUT" } : (response ?? { ok: false, error: "NO_ACK" })
      );
    });
  });

export const sendEncrypted = async ({ socket, ring, peerId, conversationId, text, clientId }) => {
  const myKey = getActiveKey(ring);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { key: theirKey } = await getCurrentKey(peerId);
    const sealed = sealMessage(text, myKey, theirKey);

    const ack = await emitAck(socket, "message:send", { conversationId, ...sealed, clientId });

    if (ack.ok || ack.error !== "STALE_RECIPIENT_KEY") return ack;
  }

  return { ok: false, error: "STALE_RECIPIENT_KEY" };
};
