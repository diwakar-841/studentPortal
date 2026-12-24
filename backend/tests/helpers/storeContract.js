import { it, expect } from "vitest";

const event = (blockNumber, logIndex, name = "VoteCast", electionId = "0xe1") => ({
  name,
  blockNumber,
  blockHash: `hash-${blockNumber}`,
  txHash: `tx-${blockNumber}-${logIndex}`,
  logIndex,
  args: { id: electionId, voter: `voter-${blockNumber}-${logIndex}` }
});

const positions = (events) => events.map((e) => `${e.blockNumber}.${e.logIndex}`);

export const runStoreContract = (makeStore) => {
  it("saves a batch with its checkpoint, and lists checkpoints newest first", async () => {
    const store = await makeStore();

    await store.commitBatch({
      from: 0,
      events: [event(1, 0), event(2, 0)],
      checkpoint: { number: 3, hash: "h3" }
    });
    await store.commitBatch({
      from: 4,
      events: [event(5, 0)],
      checkpoint: { number: 6, hash: "h6" }
    });

    expect(await store.getCheckpoints(10)).toEqual([
      { number: 6, hash: "h6" },
      { number: 3, hash: "h3" }
    ]);
    expect(await store.getCheckpoints(1)).toEqual([{ number: 6, hash: "h6" }]);
    expect(positions(await store.readEvents())).toEqual(["1.0", "2.0", "5.0"]);
  });

  it("replaces everything from `from` onwards, so doing a batch twice changes nothing", async () => {
    const store = await makeStore();

    await store.commitBatch({
      from: 0,
      events: [event(1, 0), event(2, 0)],
      checkpoint: { number: 2, hash: "h2" }
    });

    await store.commitBatch({
      from: 3,
      events: [event(3, 0), event(4, 0)],
      checkpoint: { number: 4, hash: "h4" }
    });
    await store.commitBatch({
      from: 3,
      events: [event(3, 0), event(4, 0)],
      checkpoint: { number: 4, hash: "h4" }
    });
    expect(positions(await store.readEvents())).toEqual(["1.0", "2.0", "3.0", "4.0"]);

    await store.commitBatch({
      from: 3,
      events: [event(4, 1)],
      checkpoint: { number: 4, hash: "h4-new" }
    });
    expect(positions(await store.readEvents())).toEqual(["1.0", "2.0", "4.1"]);
    expect(await store.getCheckpoints(1)).toEqual([{ number: 4, hash: "h4-new" }]);
  });

  it("rewinds: forgets events and checkpoints above a block, and keeps the rest", async () => {
    const store = await makeStore();

    await store.commitBatch({
      from: 0,
      events: [event(1, 0)],
      checkpoint: { number: 2, hash: "h2" }
    });
    await store.commitBatch({
      from: 3,
      events: [event(3, 0), event(4, 0)],
      checkpoint: { number: 4, hash: "h4" }
    });
    await store.commitBatch({
      from: 5,
      events: [event(6, 0)],
      checkpoint: { number: 6, hash: "h6" }
    });

    await store.rewindTo(2);

    expect(positions(await store.readEvents())).toEqual(["1.0"]);
    expect(await store.getCheckpoints(10)).toEqual([{ number: 2, hash: "h2" }]);
  });

  it("returns the events of one election, in chain order", async () => {
    const store = await makeStore();

    await store.commitBatch({
      from: 0,
      events: [
        event(1, 1, "VoteCast", "0xe1"),
        event(1, 0, "VoteCast", "0xe2"),
        event(2, 0, "VoteCast", "0xe1"),
        event(1, 0, "ElectionCreated", "0xe1")
      ].map((e, i) => ({ ...e, txHash: `tx-${i}` })),
      checkpoint: { number: 2, hash: "h2" }
    });

    expect(positions(await store.readEvents("0xe1"))).toEqual(["1.0", "1.1", "2.0"]);
    expect(positions(await store.readEvents("0xe2"))).toEqual(["1.0"]);
    expect((await store.readEvents()).length).toBe(4);
  });

  it("can be reset", async () => {
    const store = await makeStore();

    await store.commitBatch({
      from: 0,
      events: [event(1, 0)],
      checkpoint: { number: 1, hash: "h1" }
    });
    await store.reset();

    expect(await store.readEvents()).toEqual([]);
    expect(await store.getCheckpoints(10)).toEqual([]);
  });

  it("says which elections lost events when it rewinds", async () => {
    const store = await makeStore();

    await store.commitBatch({
      from: 0,
      events: [event(1, 0, "VoteCast", "0xe1")],
      checkpoint: { number: 2, hash: "h2" }
    });
    await store.commitBatch({
      from: 3,
      events: [
        event(3, 0, "VoteCast", "0xe2"),
        event(4, 0, "VoteCast", "0xe3"),
        event(4, 1, "VoteCast", "0xe3")
      ],
      checkpoint: { number: 4, hash: "h4" }
    });

    expect(await store.rewindTo(2)).toEqual(["0xe2", "0xe3"]);
    expect(await store.rewindTo(2)).toEqual([]);
  });
};
