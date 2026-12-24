import { describe, it, expect } from "vitest";
import {
  createResultsBroadcaster,
  subscribeToElection,
  unsubscribeFromElection,
  roomFor,
  MAX_SUBSCRIPTIONS
} from "../src/indexer/subscriptions.js";
import { parseChange } from "../src/indexer/changeMessage.js";

const E1 = `0x${"1".repeat(64)}`;
const E2 = `0x${"2".repeat(64)}`;

const silent = { error() {} };

const fakeSocket = () => {
  const rooms = new Set();

  return {
    data: {},
    rooms,
    join: async (room) => rooms.add(room),
    leave: async (room) => rooms.delete(room)
  };
};

describe("watching an election", () => {
  const loadSnapshot = async (electionId) => ({
    results: { title: `results of ${electionId.slice(0, 4)}` },
    asOfBlock: 42
  });

  it("joins the room and returns the current results with the block they are from", async () => {
    const socket = fakeSocket();

    const reply = await subscribeToElection({ socket, electionId: E1, loadSnapshot });

    expect(reply).toMatchObject({ ok: true, electionId: E1, asOfBlock: 42 });
    expect(reply.results.title).toBe("results of 0x11");
    expect(socket.rooms.has(roomFor(E1))).toBe(true);
  });

  it("refuses anything that is not an election id, and joins nothing", async () => {
    const socket = fakeSocket();

    for (const bad of [
      undefined,
      null,
      5,
      "",
      "leader-2026",
      `0x${"A".repeat(64)}`,
      `0x${"1".repeat(63)}`,
      { $ne: 1 },
      `${E1}x`
    ]) {
      expect((await subscribeToElection({ socket, electionId: bad, loadSnapshot })).error).toBe(
        "INVALID_ELECTION_ID"
      );
    }

    expect(socket.rooms.size).toBe(0);
  });

  it("limits how many elections one connection can watch, but allows watching the same one twice", async () => {
    const socket = fakeSocket();
    const id = (n) => `0x${n.toString(16).padStart(64, "0")}`;

    for (let n = 1; n <= MAX_SUBSCRIPTIONS; n += 1) {
      expect((await subscribeToElection({ socket, electionId: id(n), loadSnapshot })).ok).toBe(
        true
      );
    }

    expect((await subscribeToElection({ socket, electionId: id(99), loadSnapshot })).error).toBe(
      "TOO_MANY_SUBSCRIPTIONS"
    );
    expect((await subscribeToElection({ socket, electionId: id(1), loadSnapshot })).ok).toBe(true);
    expect(socket.rooms.size).toBe(MAX_SUBSCRIPTIONS);
  });

  it("can stop watching, which frees a place", async () => {
    const socket = fakeSocket();

    await subscribeToElection({ socket, electionId: E1, loadSnapshot, max: 1 });
    expect(
      (await subscribeToElection({ socket, electionId: E2, loadSnapshot, max: 1 })).error
    ).toBe("TOO_MANY_SUBSCRIPTIONS");

    expect(await unsubscribeFromElection({ socket, electionId: E1 })).toEqual({ ok: true });
    expect(socket.rooms.size).toBe(0);
    expect((await subscribeToElection({ socket, electionId: E2, loadSnapshot, max: 1 })).ok).toBe(
      true
    );
  });

  it("joins before reading the snapshot, so an update in between is not lost", async () => {
    const socket = fakeSocket();
    let joinedWhenRead = null;

    await subscribeToElection({
      socket,
      electionId: E1,
      loadSnapshot: async () => {
        joinedWhenRead = socket.rooms.has(roomFor(E1));
        return { results: null, asOfBlock: 1 };
      }
    });

    expect(joinedWhenRead).toBe(true);
  });
});

describe("sending live updates", () => {
  const setup = (loadResults) => {
    const sent = [];
    const broadcaster = createResultsBroadcaster({
      loadResults,
      emit: (room, event, payload) => sent.push({ room, event, payload }),
      debounceMs: 5,
      logger: silent
    });

    return { sent, broadcaster };
  };

  it("sends each changed election to its own room, with the freshness of the data", async () => {
    const { sent, broadcaster } = setup(async (id) => ({ title: id }));

    broadcaster.notify({ electionIds: [E1, E2], asOfBlock: 10, head: 12 });
    await broadcaster.flush();

    expect(sent).toEqual([
      {
        room: roomFor(E1),
        event: "results:update",
        payload: { electionId: E1, results: { title: E1 }, asOfBlock: 10, head: 12 }
      },
      {
        room: roomFor(E2),
        event: "results:update",
        payload: { electionId: E2, results: { title: E2 }, asOfBlock: 10, head: 12 }
      }
    ]);
  });

  it("merges a burst of changes into one message with the latest numbers", async () => {
    let version = 0;
    const { sent, broadcaster } = setup(async () => ({ version: ++version }));

    broadcaster.notify({ electionIds: [E1], asOfBlock: 1, head: 1 });
    broadcaster.notify({ electionIds: [E1], asOfBlock: 2, head: 2 });
    broadcaster.notify({ electionIds: [E1], asOfBlock: 3, head: 3 });
    await broadcaster.flush();

    expect(sent.length).toBe(1);
    expect(sent[0].payload).toMatchObject({ asOfBlock: 3, results: { version: 1 } });
  });

  it("sends on its own after the delay, and sends nothing when nothing changed", async () => {
    const { sent, broadcaster } = setup(async () => ({}));

    broadcaster.notify({ electionIds: [], asOfBlock: 1, head: 1 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent.length).toBe(0);

    broadcaster.notify({ electionIds: [E1], asOfBlock: 2, head: 2 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent.length).toBe(1);
  });

  it("tells watchers when an election disappeared in a reorganisation", async () => {
    const { sent, broadcaster } = setup(async () => null);

    broadcaster.notify({ electionIds: [E1], asOfBlock: 5, head: 5 });
    await broadcaster.flush();

    expect(sent[0].payload).toMatchObject({ electionId: E1, results: null });
  });

  it("keeps going when one election cannot be loaded", async () => {
    const { sent, broadcaster } = setup(async (id) => {
      if (id === E1) throw new Error("database down");
      return { ok: true };
    });

    broadcaster.notify({ electionIds: [E1, E2], asOfBlock: 1, head: 1 });
    await broadcaster.flush();

    expect(sent.map((message) => message.room)).toEqual([roomFor(E2)]);
  });

  it("stops cleanly", async () => {
    const { sent, broadcaster } = setup(async () => ({}));

    broadcaster.notify({ electionIds: [E1], asOfBlock: 1, head: 1 });
    broadcaster.close();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(sent.length).toBe(0);
  });
});

describe("messages from the change feed", () => {
  it("accepts a well-formed change", () => {
    expect(
      parseChange(JSON.stringify({ electionIds: [E1], reorganised: false, asOfBlock: 7, head: 9 }))
    ).toEqual({ electionIds: [E1], asOfBlock: 7, head: 9 });
  });

  it("ignores anything else", () => {
    for (const bad of [
      "not json",
      "null",
      "5",
      "{}",
      JSON.stringify({ electionIds: "x" }),
      JSON.stringify({ electionIds: [1] })
    ]) {
      expect(parseChange(bad)).toBeNull();
    }

    expect(parseChange(JSON.stringify({ electionIds: [E1], asOfBlock: "7", head: 1.5 }))).toEqual({
      electionIds: [E1],
      asOfBlock: null,
      head: null
    });
  });
});
