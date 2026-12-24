import { listConversations } from "../api/chat.js";
import { openMessage } from "../crypto/chat.js";

export const fetchConversations = async (myId, ring, directory) => {
  const data = await listConversations();

  return Promise.all(
    data.conversations.map(async (conversation) => {
      if (!conversation.lastMessage) return { ...conversation, preview: "" };

      const opened = await openMessage(conversation.lastMessage, myId, ring, directory);

      return { ...conversation, preview: opened.ok ? opened.text : "🔒 can't decrypt" };
    })
  );
};
