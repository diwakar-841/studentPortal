import { describe, it, expect } from "vitest";
import { createIndexer } from "../src/indexer/indexer.js";
import { buildResults } from "../src/indexer/results.js";
import { FakeChain, createMemoryStore } from "./helpers/fakeChain.js";

const ELECTION = "0xelection";
const ALICE = "0xAlice";
const BOB = "0xBob";
const CAROL = "0xCarol";

const ev = (name, args) => ({ name, args: { id: ELECTION, ...args } });

const silent = { info() {}, error() {} };

const code = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error.code ?? error.message;
  }

  return null;
};

const setup = (options = {}) => {
  const chain = new FakeChain();
  const store = createMemoryStore();
  const indexer = createIndexer({
    source: chain.source(),
    store,
    confirmations: 0,
    logger: silent,
    ...options
  });

  return { chain, store, indexer };
};

const summary = async (store) =>
  (await store.readEvents()).map(
    (e) => `${e.blockNumber}:${e.name}:${e.args.voter ?? e.args.candidate ?? e.args.title}`
  );

describe("catching up", () => {
  it("copies every event, in batches, from the start block", async () => {
    const { chain, store, indexer } = setup({ batchSize: 3 });

    chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE }), ev("VoterAuthorized", { voter: BOB })]);
    chain.mineEmpty(5).mine([ev("CandidateRegistered", { candidate: ALICE, name: "Alice" })]);

    const result = await indexer.syncOnce();

    expect(result).toMatchObject({
      head: 8,
      batches: 3,
      indexed: 4,
      lastBlock: 8,
      reorganised: false
    });
    expect(await summary(store)).toEqual([
      "1:ElectionCreated:Leader",
      "2:VoterAuthorized:0xAlice",
      "2:VoterAuthorized:0xBob",
      "8:CandidateRegistered:0xAlice"
    ]);
  });

  it("ignores blocks before the start block", async () => {
    const { chain, store, indexer } = setup({ startBlock: 3 });

    chain
      .mine([ev("ElectionCreated", { title: "Old" })])
      .mine()
      .mine([ev("ElectionCreated", { title: "New" })]);
    await indexer.syncOnce();

    expect(await summary(store)).toEqual(["3:ElectionCreated:New"]);
  });

  it("stays behind the head by the number of confirmations, and catches up as blocks arrive", async () => {
    const { chain, store, indexer } = setup({ confirmations: 2 });

    chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE })])
      .mine([ev("VoterAuthorized", { voter: BOB })]);

    expect((await indexer.syncOnce()).lastBlock).toBe(1);
    expect(await summary(store)).toEqual(["1:ElectionCreated:Leader"]);

    chain.mineEmpty(2);
    expect((await indexer.syncOnce()).lastBlock).toBe(3);
    expect((await store.readEvents()).length).toBe(3);
  });

  it("does almost nothing when there is nothing new", async () => {
    const { chain, indexer } = setup();

    chain.mine([ev("ElectionCreated", { title: "Leader" })]);
    await indexer.syncOnce();

    const before = chain.rpcCalls;
    const result = await indexer.syncOnce();

    expect(result).toMatchObject({ batches: 0, indexed: 0, reorganised: false });
    expect(chain.rpcCalls - before).toBe(1);
  });
});

describe("restarting", () => {
  it("continues where it stopped, without duplicates", async () => {
    const { chain, store, indexer } = setup();

    chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE })]);
    await indexer.syncOnce();

    chain.mine([ev("VoterAuthorized", { voter: BOB })]);
    const restarted = createIndexer({
      source: chain.source(),
      store,
      confirmations: 0,
      logger: silent
    });
    const result = await restarted.syncOnce();

    expect(result).toMatchObject({ batches: 1, indexed: 1 });
    expect((await store.readEvents()).length).toBe(3);
  });

  it("survives a crash half-way through saving a batch", async () => {
    const { chain, store } = setup();

    chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE })]);

    const crashing = {
      ...store,
      commitBatch: async ({ from, events }) => {
        store.state.events = store.state.events.filter((e) => e.blockNumber < from);
        store.state.events.push(...events);
        throw new Error("process killed");
      }
    };

    const first = createIndexer({
      source: chain.source(),
      store: crashing,
      confirmations: 0,
      logger: silent
    });
    expect(await code(() => first.syncOnce())).toBe("process killed");
    expect((await store.readEvents()).length).toBe(2);

    const second = createIndexer({
      source: chain.source(),
      store,
      confirmations: 0,
      logger: silent
    });
    await second.syncOnce();

    expect((await store.readEvents()).length).toBe(2);
    expect((await store.getCheckpoints(10)).length).toBe(1);
  });
});

describe("reorganisations", () => {
  const build = () => {
    const w = setup({ batchSize: 1 });

    w.chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE }), ev("VoterAuthorized", { voter: BOB })])
      .mine([ev("CandidateRegistered", { candidate: ALICE, name: "Alice" })])
      .mine([ev("VoteCast", { voter: ALICE, candidate: ALICE })])
      .mine([ev("VoteCast", { voter: BOB, candidate: ALICE })]);

    return w;
  };

  it("replaces the events of a fork that no longer exists", async () => {
    const { chain, store, indexer } = build();
    await indexer.syncOnce();

    chain.reorganise(2, [
      [ev("CandidateRegistered", { candidate: BOB, name: "Bob" })],
      [ev("VoteCast", { voter: BOB, candidate: BOB })],
      []
    ]);

    const result = await indexer.syncOnce();

    expect(result).toMatchObject({ reorganised: true, lastBlock: 6 });
    expect(await summary(store)).toEqual([
      "1:ElectionCreated:Leader",
      "2:VoterAuthorized:0xAlice",
      "2:VoterAuthorized:0xBob",
      "3:CandidateRegistered:0xAlice",
      "4:CandidateRegistered:0xBob",
      "5:VoteCast:0xBob"
    ]);
  });

  it("handles a chain that became shorter", async () => {
    const { chain, store, indexer } = build();
    await indexer.syncOnce();

    chain.reorganise(3, []);

    await indexer.syncOnce();

    expect(await summary(store)).toEqual([
      "1:ElectionCreated:Leader",
      "2:VoterAuthorized:0xAlice",
      "2:VoterAuthorized:0xBob"
    ]);
  });

  it("leaves the results right, because they are recomputed from the events", async () => {
    const { chain, store, indexer } = build();
    await indexer.syncOnce();

    const before = buildResults(await store.readEvents(ELECTION));
    expect(before.results.map((r) => [r.name, r.votes])).toEqual([["Alice", 2]]);

    chain.reorganise(1, [
      [
        ev("VoteCast", { voter: BOB, candidate: ALICE }),
        ev("VoteCast", { voter: CAROL, candidate: ALICE })
      ]
    ]);
    chain.reorganise(1, [[]]);

    await indexer.syncOnce();

    const after = buildResults(await store.readEvents(ELECTION));
    expect(after.results.map((r) => [r.name, r.votes])).toEqual([["Alice", 1]]);
    expect(after.totalVotes).toBe(1);
  });

  it("starts again from scratch when it holds the whole history and nothing matches (a restarted dev chain)", async () => {
    const { chain, store, indexer } = setup({ batchSize: 100 });

    chain.mine([ev("ElectionCreated", { title: "Old chain" })]).mineEmpty(3);
    await indexer.syncOnce();

    const fresh = new FakeChain().mine([ev("ElectionCreated", { title: "New chain" })]);
    const restarted = createIndexer({
      source: fresh.source(),
      store,
      confirmations: 0,
      logger: silent
    });

    expect((await restarted.syncOnce()).reorganised).toBe(true);
    expect(await summary(store)).toEqual(["1:ElectionCreated:New chain"]);
  });

  it("stops, rather than guess, when a full window of checkpoints no longer matches", async () => {
    const { chain, store, indexer } = setup({ batchSize: 1, checkpointWindow: 3 });

    chain.mine().mine().mine().mine();
    await indexer.syncOnce();

    chain.reorganise(4, [[], [], [], []]);

    expect(await code(() => indexer.syncOnce())).toBe("REORG_TOO_DEEP");
    expect((await store.getCheckpoints(10)).length).toBe(5);
  });

  it("discards a read that was overtaken by a reorganisation, and succeeds on the next pass", async () => {
    const { chain, store, indexer } = setup();

    chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE })]);

    chain.beforeGetEvents = () => {
      chain.beforeGetEvents = null;
      chain.reorganise(1, [[ev("VoterAuthorized", { voter: CAROL })]]);
    };

    expect(await code(() => indexer.syncOnce())).toBe("CHAIN_MOVED");
    expect((await store.readEvents()).length).toBe(0);

    await indexer.syncOnce();
    expect(await summary(store)).toEqual(["1:ElectionCreated:Leader", "2:VoterAuthorized:0xCarol"]);
  });

  it("also notices a reorganisation that happens just after the logs were read", async () => {
    const { chain, store, indexer } = setup();

    chain
      .mine([ev("ElectionCreated", { title: "Leader" })])
      .mine([ev("VoterAuthorized", { voter: ALICE })]);

    chain.afterGetEvents = () => {
      chain.afterGetEvents = null;
      chain.reorganise(1, [[ev("VoterAuthorized", { voter: CAROL })]]);
    };

    expect(await code(() => indexer.syncOnce())).toBe("CHAIN_MOVED");
    expect((await store.readEvents()).length).toBe(0);
  });
});

describe("telling others what changed", () => {
  const E2 = "0xelection2";
  const other = (name, args) => ({ name, args: { id: E2, ...args } });

  const listen = () => {
    const calls = [];
    return { calls, onChange: async (change) => calls.push(change) };
  };

  it("reports which elections got new events, once each, and where the index is", async () => {
    const { calls, onChange } = listen();
    const { chain, indexer } = setup({ onChange });

    chain
      .mine([ev("ElectionCreated", { title: "A" }), other("ElectionCreated", { title: "B" })])
      .mine([ev("VoterAuthorized", { voter: ALICE })]);
    await indexer.syncOnce();

    expect(calls).toEqual([
      { electionIds: [ELECTION, E2], reorganised: false, asOfBlock: 2, head: 2 }
    ]);

    await indexer.syncOnce();
    expect(calls.length).toBe(1);
  });

  it("also reports the elections that lost events in a reorganisation, even if nothing replaced them", async () => {
    const { calls, onChange } = listen();
    const { chain, indexer } = setup({ onChange, batchSize: 1 });

    chain
      .mine([ev("ElectionCreated", { title: "A" })])
      .mine([other("ElectionCreated", { title: "B" })])
      .mine([ev("VoteCast", { voter: ALICE, candidate: BOB })]);
    await indexer.syncOnce();
    calls.length = 0;

    chain.reorganise(2, [[]]);
    await indexer.syncOnce();

    expect(calls).toEqual([
      { electionIds: [ELECTION, E2], reorganised: true, asOfBlock: 2, head: 2 }
    ]);
  });

  it("still announces a rewind when the same pass then fails", async () => {
    const { calls, onChange } = listen();
    const { chain, indexer } = setup({ onChange, batchSize: 1 });

    chain
      .mine([ev("ElectionCreated", { title: "A" })])
      .mine([ev("VoteCast", { voter: ALICE, candidate: BOB })]);
    await indexer.syncOnce();
    calls.length = 0;

    chain.reorganise(1, [[]]);
    chain.beforeGetEvents = () => {
      chain.beforeGetEvents = null;
      chain.reorganise(1, [[]]);
    };

    expect(await code(() => indexer.syncOnce())).toBe("CHAIN_MOVED");
    expect(calls.length).toBe(1);
    expect(calls[0]).toMatchObject({ electionIds: [ELECTION], reorganised: true });
  });

  it("is not stopped by a listener that fails", async () => {
    const { chain, store, indexer } = setup({
      onChange: async () => {
        throw new Error("redis is down");
      }
    });

    chain.mine([ev("ElectionCreated", { title: "A" })]);

    expect((await indexer.syncOnce()).indexed).toBe(1);
    expect((await store.readEvents()).length).toBe(1);
  });
});

describe("running continuously", () => {
  const waitFor = async (condition) => {
    for (let i = 0; i < 200; i += 1) {
      if (await condition()) return true;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    return false;
  };

  it("retries after a failed pass, and stops when told to", async () => {
    const { chain, store } = setup();
    chain.mine([ev("ElectionCreated", { title: "Leader" })]);

    let failures = 1;
    const flaky = {
      ...chain.source(),
      getHeadNumber: async () => {
        if (failures-- > 0) throw new Error("ECONNRESET");
        return chain.head;
      }
    };

    const controller = new AbortController();
    const indexer = createIndexer({ source: flaky, store, confirmations: 0, logger: silent });
    const finished = indexer.run({ pollMs: 1, signal: controller.signal });

    expect(await waitFor(async () => (await store.readEvents()).length === 1)).toBe(true);

    controller.abort();
    await finished;
  });

  it("does not retry REORG_TOO_DEEP", async () => {
    const { chain, store } = setup({ batchSize: 1, checkpointWindow: 2 });
    chain.mine().mine().mine();
    await createIndexer({
      source: chain.source(),
      store,
      confirmations: 0,
      batchSize: 1,
      checkpointWindow: 2,
      logger: silent
    }).syncOnce();

    chain.reorganise(3, [[], [], []]);

    const indexer = createIndexer({
      source: chain.source(),
      store,
      confirmations: 0,
      batchSize: 1,
      checkpointWindow: 2,
      logger: silent
    });

    expect(await code(() => indexer.run({ pollMs: 1 }))).toBe("REORG_TOO_DEEP");
  });
});

describe("the read model", () => {
  const events = [
    ev("ElectionCreated", { title: "Student Leader" }),
    ev("VoterAuthorized", { voter: ALICE }),
    ev("VoterAuthorized", { voter: BOB }),
    ev("VoterAuthorized", { voter: CAROL }),
    ev("CandidateRegistered", { candidate: ALICE, name: "Alice" }),
    ev("CandidateRegistered", { candidate: BOB, name: "Bob" })
  ];

  it("is empty for an election that does not exist", () => {
    expect(buildResults([])).toBeNull();
    expect(buildResults([ev("VoterAuthorized", { voter: ALICE })])).toBeNull();
  });

  it("counts votes, turnout and the leader", () => {
    const result = buildResults([
      ...events,
      ev("VoteCast", { voter: ALICE, candidate: ALICE }),
      ev("VoteCast", { voter: BOB, candidate: ALICE }),
      ev("VoteCast", { voter: CAROL, candidate: BOB })
    ]);

    expect(result).toMatchObject({
      title: "Student Leader",
      eligible: 3,
      totalVotes: 3,
      turnout: 1,
      tied: false
    });
    expect(result.results.map((r) => [r.name, r.votes])).toEqual([
      ["Alice", 2],
      ["Bob", 1]
    ]);
    expect(result.leaders.map((r) => r.name)).toEqual(["Alice"]);
  });

  it("shows a tie, and no leader before any vote", () => {
    expect(buildResults(events)).toMatchObject({ leaders: [], tied: false, totalVotes: 0 });

    const tie = buildResults([
      ...events,
      ev("VoteCast", { voter: ALICE, candidate: ALICE }),
      ev("VoteCast", { voter: BOB, candidate: BOB })
    ]);
    expect(tie.tied).toBe(true);
    expect(tie.leaders.length).toBe(2);
  });
});
