import { describe, expect, it, vi } from "vitest";
import { subscribeResults, unsubscribeResults } from "./results.js";

const fakeSocket = (reply) => {
  const emit = vi.fn((event, payload, ack) => reply(event, payload, ack));
  return { emit, socket: { timeout: () => ({ emit }) } };
};

describe("subscribeResults", () => {
  it("sends the election id and resolves with the server answer", async () => {
    const { socket, emit } = fakeSocket((_e, payload, ack) =>
      ack(null, { ok: true, electionId: payload.electionId, results: null, asOfBlock: 7 })
    );

    const answer = await subscribeResults(socket, "0xabc");

    expect(emit).toHaveBeenCalledWith(
      "results:subscribe",
      { electionId: "0xabc" },
      expect.any(Function)
    );
    expect(answer).toMatchObject({ ok: true, asOfBlock: 7 });
  });

  it("turns a timeout into a normal failure instead of throwing", async () => {
    const { socket } = fakeSocket((_e, _p, ack) => ack(new Error("timeout")));
    expect(await subscribeResults(socket, "0xabc")).toEqual({ ok: false, error: "TIMEOUT" });
  });

  it("treats an empty answer as a failure", async () => {
    const { socket } = fakeSocket((_e, _p, ack) => ack(null, undefined));
    expect(await subscribeResults(socket, "0xabc")).toEqual({ ok: false, error: "NO_ACK" });
  });
});

describe("unsubscribeResults", () => {
  it("uses the unsubscribe event", async () => {
    const { socket, emit } = fakeSocket((_e, _p, ack) => ack(null, { ok: true }));
    await unsubscribeResults(socket, "0xabc");
    expect(emit.mock.calls[0][0]).toBe("results:unsubscribe");
  });
});
