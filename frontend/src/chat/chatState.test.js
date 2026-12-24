import { describe, expect, it } from "vitest";
import { chatReducer, initialState, tickFor, tickLabel, toView, upsert } from "./chatState.js";

const msg = (o) => ({ createdAt: "2026-01-01T00:00:01Z", mine: true, status: "sent", ...o });

describe("upsert", () => {
  it("merges the server copy into the optimistic one and keeps the text", () => {
    let list = upsert([], msg({ clientId: "c1", text: "hi", status: "sending" }));
    list = upsert(list, msg({ id: "m1", clientId: "c1", createdAt: "2026-01-01T00:00:02Z" }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "m1", text: "hi", status: "sent" });
  });

  it("ignores duplicates by id and keeps time order", () => {
    let list = upsert([], msg({ id: "m1" }));
    list = upsert(list, msg({ id: "m1" }));
    list = upsert(list, msg({ id: "m0", createdAt: "2025-01-01T00:00:00Z" }));
    expect(list.map((m) => m.id)).toEqual(["m0", "m1"]);
  });
});

describe("chatReducer", () => {
  const start = chatReducer(initialState, {
    type: "message",
    conversationId: "a",
    view: msg({ id: "m1" })
  });

  it("shows ✓✓ after delivered and ✓✓ read after the peer reads", () => {
    let s = chatReducer(start, {
      type: "delivered",
      conversationId: "a",
      messageIds: ["m1"],
      at: "T"
    });
    expect(tickFor(s.messages.a[0])).toBe("✓✓");
    s = chatReducer(s, { type: "read", conversationId: "a", readBy: "you", myId: "me", at: "R" });
    expect(tickFor(s.messages.a[0])).toBe("✓✓");
  });

  it("does not tick my messages when I am the one who read", () => {
    const s = chatReducer(start, {
      type: "read",
      conversationId: "a",
      readBy: "me",
      myId: "me",
      at: "R"
    });
    expect(s.messages.a[0].readAt).toBeUndefined();
  });

  it("marks only unsent messages as failed", () => {
    let s = chatReducer(initialState, {
      type: "message",
      conversationId: "a",
      view: msg({ clientId: "c9", status: "sending" })
    });
    s = chatReducer(s, { type: "failed", conversationId: "a", clientId: "c9", error: "x" });
    expect(s.messages.a[0].status).toBe("failed");
    const sent = chatReducer(start, {
      type: "failed",
      conversationId: "a",
      clientId: "m1",
      error: "x"
    });
    expect(sent.messages.a[0].status).toBe("sent");
  });
});

describe("toView", () => {
  it("carries the failure reason instead of text", () => {
    const view = toView({ senderId: "1" }, "2", { ok: false, reason: "MISSING_SECRET_KEY" });
    expect(view).toMatchObject({ mine: false, problem: "MISSING_SECRET_KEY", text: undefined });
  });
});

describe("tickLabel", () => {
  it("describes every delivery state in words", () => {
    expect(tickLabel(msg({ status: "sending" }))).toBe("Sending");
    expect(tickLabel(msg({ status: "failed" }))).toBe("Failed to send");
    expect(tickLabel(msg({}))).toBe("Sent");
    expect(tickLabel(msg({ deliveredAt: "T" }))).toBe("Delivered");
    expect(tickLabel(msg({ deliveredAt: "T", readAt: "R" }))).toBe("Read");
  });

  it("never returns the same words as a symbol-only tick", () => {
    expect(tickFor(msg({ readAt: "R" }))).not.toBe(tickLabel(msg({ readAt: "R" })));
  });
});
