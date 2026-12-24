import { registerConnectionHandler } from "../config/socket.js";
import { sendMessage, deliverPending, toMessagePayload } from "../service/chatService.js";
import { logger } from "../config/logger.js";

registerConnectionHandler((io, socket) => {
  const { id } = socket.data.user;

  socket.on("message:send", async (data, ack) => {
    if (typeof ack !== "function") return;

    try {
      const { conversationId, ciphertext, nonce, senderKeyId, recipientKeyId, clientId } =
        data ?? {};

      const { message, duplicate } = await sendMessage({
        senderId: id,
        conversationId,
        ciphertext,
        nonce,
        senderKeyId,
        recipientKeyId,
        clientId
      });

      ack({ ok: true, message: toMessagePayload(message), duplicate });
    } catch (error) {
      if (!error.statusCode) {
        logger.error({ err: error }, "message:send failed");
      }

      ack({ ok: false, error: error.statusCode ? error.message : "SERVER_ERROR" });
    }
  });

  deliverPending(id).catch((error) =>
    logger.warn({ err: error }, "Could not deliver pending messages")
  );
});
