import { describe, it, expect } from "vitest";
import { createIndexer } from "../src/indexer/indexer.js";
import { auditIndex } from "../src/indexer/audit.js";
import { FakeChain, createMemoryStore } from "./helpers/fakeChain.js";

const E = "0xelection";
const ALICE = "0xAlice";
const BOB = "0xBob";
const CAROL = "0xCarol";

const ev = (name, args) => ({ name, args: { id: E, ...args } });
const silent = { info() {}, error() {} };

const build = async (options = {}) => {
  const chain = new FakeChain();
  const store = createMemoryStore();
  const indexer = createIndexer({
    source: chain.source(),
    store,
    confirmations: 0,
    logger: silent,
    ...options
  });

  chain.mine([ev("ElectionCreated", { title: "Leader" })]);
  chain.mine([
    ev("VoterAuthorized", { voter: ALICE }),
    ev("VoterAuthorized", { voter: BOB }),
    ev("VoterAuthorized", { voter: CAROL })
  ]);
  chain.mine([
    ev("CandidateRegistered", { candidate: ALICE, name: "Alice" }),
    ev("CandidateRegistered", { candidate: BOB, name: "Bob" })
  ]);
  chain.mine([
    ev("VoteCast", { voter: ALICE, candidate: ALICE }),
    ev("VoteCast", { voter: BOB, candidate: ALICE })
  ]);
  chain.mine([ev("VoteCast", { voter: CAROL, candidate: BOB })]);

  await indexer.syncOnce();

  return {
    chain,
    store,
    indexer,
    audit: () => auditIndex({ source: chain.source(), store, batchSize: 2 })
  };
};

describe("auditing the database against the chain", () => {
  it("passes when the database is a faithful copy", async () => {
    const { audit } = await build();
    const report = await audit();

    expect(report).toMatchObject({
      status: "OK",
      checkedUpTo: 5,
      chainEvents: 9,
      databaseEvents: 9
    });
    expect(report.missing.count).toBe(0);
    expect(report.elections).toEqual([{ id: E, ok: true, problems: [] }]);
  });

  it("has nothing to say about an empty database", async () => {
    const chain = new FakeChain().mine([ev("ElectionCreated", { title: "Leader" })]);

    expect(await auditIndex({ source: chain.source(), store: createMemoryStore() })).toEqual({
      status: "EMPTY"
    });
  });

  it("does not call a database that is merely behind the chain wrong", async () => {
    const { chain, audit } = await build();

    chain.mine([ev("VoteCast", { voter: CAROL, candidate: ALICE })]);

    expect((await audit()).status).toBe("OK");
  });

  it("ignores events past the checkpoint, which a crash can leave behind until the next pass redoes them", async () => {
    const { store, audit } = await build();

    store.state.events.push({
      name: "VoteCast",
      blockNumber: 6,
      blockHash: "hash-6",
      txHash: "tx-half-saved",
      logIndex: 0,
      args: { id: E, voter: "0xLate", candidate: BOB }
    });

    expect((await audit()).status).toBe("OK");
  });

  it("finds an event that was deleted from the database", async () => {
    const { store, audit } = await build();

    store.state.events = store.state.events.filter(
      (event) => !(event.name === "VoteCast" && event.args.voter === CAROL)
    );

    const report = await audit();

    expect(report.status).toBe("MISMATCH");
    expect(report.missing.count).toBe(1);
    expect(report.elections[0].problems).toEqual(["TOTAL_VOTES", `VOTES:${BOB}`]);
  });

  it("finds a vote that was invented in the database", async () => {
    const { store, audit } = await build();

    store.state.events.push({
      name: "VoteCast",
      blockNumber: 5,
      blockHash: "hash-5-v5",
      txHash: "tx-fake",
      logIndex: 7,
      args: { id: E, voter: "0xGhost", candidate: BOB }
    });

    const report = await audit();

    expect(report.status).toBe("MISMATCH");
    expect(report.unexpected.count).toBe(1);
    expect(report.elections[0].problems.includes(`VOTES:${BOB}`)).toBe(true);
  });

  it("finds an event that was altered", async () => {
    const { store, audit } = await build();

    const vote = store.state.events.find(
      (event) => event.args.voter === CAROL && event.name === "VoteCast"
    );
    vote.args = { ...vote.args, candidate: ALICE };

    const report = await audit();

    expect(report.status).toBe("MISMATCH");
    expect(report.different.count).toBe(1);
    expect(report.missing.count + report.unexpected.count).toBe(0);
    expect(report.elections[0].problems).toEqual([`VOTES:${ALICE}`, `VOTES:${BOB}`]);
  });

  it("compares keys in any order, so a re-ordered record is not a false alarm", async () => {
    const { store, audit } = await build();

    for (const event of store.state.events)
      event.args = Object.fromEntries(Object.entries(event.args).reverse());

    expect((await audit()).status).toBe("OK");
  });

  it("asks the contract too, which catches a change that no event announced", async () => {
    const { chain, store, indexer, audit } = await build();

    chain.mine([], { silent: [ev("VoteCast", { voter: "0xHidden", candidate: BOB })] });
    await indexer.syncOnce();

    const report = await audit();

    expect(report.missing.count + report.unexpected.count + report.different.count).toBe(0);
    expect(report.status).toBe("MISMATCH");
    expect(report.elections[0].problems).toEqual(["TOTAL_VOTES", `VOTES:${BOB}`]);
    expect(store.state.events.length).toBe(9);
  });

  it("finds an election the database does not know about", async () => {
    const { store, audit } = await build();

    store.state.events = store.state.events.filter((event) => event.name !== "ElectionCreated");

    const report = await audit();

    expect(report.status).toBe("MISMATCH");
    expect(report.elections[0].problems).toEqual(["MISSING_IN_DATABASE"]);
  });

  it("limits how much it lists, but still counts everything", async () => {
    const { store, chain, indexer } = await build();

    for (let i = 0; i < 30; i += 1) chain.mine([ev("VoterAuthorized", { voter: `0xv${i}` })]);
    await indexer.syncOnce();

    store.state.events = store.state.events.filter((event) => !event.args.voter?.startsWith("0xv"));

    const report = await auditIndex({ source: chain.source(), store, sampleSize: 5 });

    expect(report.missing.count).toBe(30);
    expect(report.missing.sample.length).toBe(5);
  });

  it("says 'ask again' while the chain is being reorganised, instead of blaming the database", async () => {
    const { chain, audit } = await build();

    chain.reorganise(1, [[ev("VoteCast", { voter: CAROL, candidate: ALICE })]]);

    expect((await audit()).status).toBe("REORG_IN_PROGRESS");
  });

  it("says 'ask again' when the chain moves while it is reading", async () => {
    const { chain, audit } = await build();

    chain.afterGetEvents = () => {
      chain.afterGetEvents = null;
      chain.reorganise(1, [[ev("VoteCast", { voter: CAROL, candidate: ALICE })]]);
    };

    expect((await audit()).status).toBe("REORG_IN_PROGRESS");
  });
});
