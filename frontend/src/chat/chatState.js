const byCreated = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

export const upsert = (list, incoming) => {
  const index = list.findIndex(
    (m) =>
      (incoming.id && m.id === incoming.id) ||
      (incoming.clientId && m.clientId === incoming.clientId)
  );

  if (index === -1) return [...list, incoming].sort(byCreated);

  const merged = { ...list[index] };
  for (const [key, value] of Object.entries(incoming)) {
    if (value !== undefined) merged[key] = value;
  }

  const next = [...list];
  next[index] = merged;
  return next.sort(byCreated);
};

export const toView = (payload, myId, opened) => ({
  id: payload.id,
  clientId: payload.clientId,
  conversationId: payload.conversationId,
  mine: String(payload.senderId) === String(myId),
  createdAt: payload.createdAt,
  deliveredAt: payload.deliveredAt,
  readAt: payload.readAt,
  text: opened.ok ? opened.text : undefined,
  problem: opened.ok ? undefined : opened.reason,
  status: "sent"
});

export const tickFor = (m) => {
  if (m.status === "sending") return "…";
  if (m.status === "failed") return "failed";
  if (m.readAt) return "✓✓";
  if (m.deliveredAt) return "✓✓";
  return "✓";
};

export const tickLabel = (m) => {
  if (m.status === "sending") return "Sending";
  if (m.status === "failed") return "Failed to send";
  if (m.readAt) return "Read";
  if (m.deliveredAt) return "Delivered";
  return "Sent";
};

export const initialState = { messages: {}, cursors: {} };

export const chatReducer = (state, action) => {
  switch (action.type) {
    case "message": {
      const { conversationId, view } = action;
      const list = state.messages[conversationId] ?? [];
      return { ...state, messages: { ...state.messages, [conversationId]: upsert(list, view) } };
    }
    case "history": {
      const { conversationId, views, nextCursor } = action;
      let list = state.messages[conversationId] ?? [];
      for (const view of views) list = upsert(list, view);
      return {
        messages: { ...state.messages, [conversationId]: list },
        cursors: { ...state.cursors, [conversationId]: nextCursor }
      };
    }
    case "failed": {
      const list = state.messages[action.conversationId] ?? [];
      const next = list.map((m) =>
        m.clientId === action.clientId && !m.id
          ? { ...m, status: "failed", error: action.error }
          : m
      );
      return { ...state, messages: { ...state.messages, [action.conversationId]: next } };
    }
    case "delivered": {
      const list = state.messages[action.conversationId];
      if (!list) return state;
      const ids = new Set(action.messageIds);
      const next = list.map((m) =>
        m.mine && ids.has(m.id) && !m.deliveredAt ? { ...m, deliveredAt: action.at } : m
      );
      return { ...state, messages: { ...state.messages, [action.conversationId]: next } };
    }
    case "read": {
      const list = state.messages[action.conversationId];
      if (!list || action.readBy === action.myId) return state;
      const next = list.map((m) =>
        m.mine && !m.readAt
          ? { ...m, deliveredAt: m.deliveredAt ?? action.at, readAt: action.at }
          : m
      );
      return { ...state, messages: { ...state.messages, [action.conversationId]: next } };
    }
    default:
      return state;
  }
};
