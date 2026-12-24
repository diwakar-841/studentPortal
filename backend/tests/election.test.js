import { describe, it, expect } from "vitest";
import { Blockchain } from "../src/chain/blockchain.js";
import { mineBlock } from "../src/chain/block.js";
import { createIdentity, signTransaction } from "../src/chain/transaction.js";
import { createElectionRules, tally, MAX_VOTERS_PER_TRANSACTION } from "../src/chain/election.js";

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 1);

const SCHEDULE = {
  candidacyStart: T0 + 1 * HOUR,
  candidacyEnd: T0 + 2 * HOUR,
  votingStart: T0 + 3 * HOUR,
  votingEnd: T0 + 4 * HOUR
};

const setup = () => {
  const clock = { time: T0 };
  const admin = createIdentity();
  const [alice, bob, carol, dave, eve] = Array.from({ length: 5 }, createIdentity);

  const chain = new Blockchain({
    difficulty: 2,
    rules: createElectionRules({ authorities: [admin.publicKey] }),
    now: () => clock.time
  });

  const submit = (identity, type, data) => {
    const tx = signTransaction(identity, { type, data });
    chain.addTransaction(tx);
    return tx;
  };

  const at = (hours) => {
    clock.time = T0 + hours * HOUR;
  };

  const create = (overrides = {}) =>
    submit(admin, "election:create", {
      electionId: "leader-2026",
      title: "Student Leader 2026",
      ...SCHEDULE,
      ...overrides
    });

  const authorize = (...people) =>
    submit(admin, "voters:authorize", {
      electionId: "leader-2026",
      voters: people.map((p) => p.publicKey)
    });

  const candidate = (person, name) =>
    submit(person, "candidate:register", { electionId: "leader-2026", name });
  const vote = (voter, forPerson) =>
    submit(voter, "vote:cast", { electionId: "leader-2026", candidate: forPerson.publicKey });

  return {
    clock,
    admin,
    alice,
    bob,
    carol,
    dave,
    eve,
    chain,
    submit,
    at,
    create,
    authorize,
    candidate,
    vote
  };
};

const runUpToVoting = () => {
  const world = setup();

  world.create();
  world.authorize(world.alice, world.bob, world.carol);
  world.chain.minePending();

  world.at(1.5);
  world.candidate(world.alice, "Alice");
  world.candidate(world.bob, "Bob");
  world.chain.minePending();

  world.at(3.5);

  return world;
};

const code = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.message;
  }

  return null;
};

describe("a complete election", () => {
  it("runs from creation to a winner, and every node can replay it to the same result", () => {
    const w = runUpToVoting();

    w.vote(w.alice, w.alice);
    w.vote(w.bob, w.alice);
    w.vote(w.carol, w.bob);
    w.chain.minePending();

    w.at(5);

    const result = tally(w.chain.state, "leader-2026", w.clock.time);

    expect(result.finished).toBe(true);
    expect(result.totalVotes).toBe(3);
    expect(result.eligible).toBe(3);
    expect(result.turnout).toBe(1);
    expect(result.winner.name).toBe("Alice");
    expect(result.winner.votes).toBe(2);
    expect(result.results.map((r) => [r.name, r.votes])).toEqual([
      ["Alice", 2],
      ["Bob", 1]
    ]);

    const replay = Blockchain.validate(w.chain.chain, {
      minDifficulty: 2,
      now: w.clock.time,
      rules: createElectionRules({ authorities: [w.admin.publicKey] })
    });

    expect(replay.valid).toBe(true);
    expect(tally(replay.state, "leader-2026", w.clock.time)).toEqual(result);
    expect(w.chain.isValid()).toBe(true);
  });

  it("shows no winner while voting is open, and reports a tie instead of picking one", () => {
    const w = runUpToVoting();

    w.vote(w.alice, w.alice);
    w.vote(w.bob, w.bob);
    w.chain.minePending();

    expect(tally(w.chain.state, "leader-2026", w.clock.time)).toMatchObject({
      finished: false,
      winner: null,
      tied: false
    });

    w.at(5);
    expect(tally(w.chain.state, "leader-2026", w.clock.time)).toMatchObject({
      finished: true,
      winner: null,
      tied: true
    });
  });

  it("reports no winner when nobody voted", () => {
    const w = runUpToVoting();
    w.at(5);

    expect(tally(w.chain.state, "leader-2026", w.clock.time)).toMatchObject({
      winner: null,
      tied: false,
      totalVotes: 0
    });
  });
});

describe("who may set up the election", () => {
  it("lets only an authority create an election or authorize voters", () => {
    const w = setup();

    expect(
      code(() =>
        w.submit(w.alice, "election:create", {
          electionId: "leader-2026",
          title: "Mine",
          ...SCHEDULE
        })
      )
    ).toBe("NOT_AUTHORIZED");

    w.create();
    w.chain.minePending();

    expect(
      code(() =>
        w.submit(w.alice, "voters:authorize", {
          electionId: "leader-2026",
          voters: [w.alice.publicKey]
        })
      )
    ).toBe("NOT_AUTHORIZED");
  });

  it("validates the schedule and the fields of a new election", () => {
    const w = setup();

    expect(code(() => w.create({ candidacyEnd: SCHEDULE.candidacyStart }))).toBe(
      "INVALID_SCHEDULE"
    );
    expect(code(() => w.create({ votingStart: SCHEDULE.candidacyEnd - 1 }))).toBe(
      "INVALID_SCHEDULE"
    );
    expect(code(() => w.create({ votingEnd: SCHEDULE.votingStart }))).toBe("INVALID_SCHEDULE");
    expect(code(() => w.create({ electionId: "Bad Id!" }))).toBe("INVALID_DATA");
    expect(code(() => w.create({ title: "" }))).toBe("INVALID_DATA");
    expect(code(() => w.create({ votingEnd: "soon" }))).toBe("INVALID_DATA");
    expect(code(() => w.create({ isAdmin: true }))).toBe("INVALID_DATA");

    w.at(1.5);
    expect(code(() => w.create())).toBe("ELECTION_ALREADY_STARTED");
  });

  it("does not allow two elections with the same id", () => {
    const w = setup();

    w.create();
    expect(code(() => w.create())).toBe("ELECTION_EXISTS");
  });
});

describe("the electoral roll", () => {
  it("rejects duplicates, bad keys, oversized batches and unknown elections", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice);

    expect(code(() => w.authorize(w.alice))).toBe("ALREADY_AUTHORIZED");
    expect(
      code(() =>
        w.submit(w.admin, "voters:authorize", { electionId: "leader-2026", voters: ["not-a-key"] })
      )
    ).toBe("INVALID_DATA");
    expect(
      code(() =>
        w.submit(w.admin, "voters:authorize", {
          electionId: "leader-2026",
          voters: [w.bob.publicKey, w.bob.publicKey]
        })
      )
    ).toBe("INVALID_DATA");
    expect(
      code(() => w.submit(w.admin, "voters:authorize", { electionId: "leader-2026", voters: [] }))
    ).toBe("INVALID_DATA");
    expect(
      code(() =>
        w.submit(w.admin, "voters:authorize", {
          electionId: "nope-2026",
          voters: [w.bob.publicKey]
        })
      )
    ).toBe("UNKNOWN_ELECTION");
    expect(
      code(() =>
        w.submit(w.admin, "voters:authorize", {
          electionId: "constructor",
          voters: [w.bob.publicKey]
        })
      )
    ).toBe("UNKNOWN_ELECTION");

    const tooMany = Array.from(
      { length: MAX_VOTERS_PER_TRANSACTION + 1 },
      () => createIdentity().publicKey
    );
    expect(
      code(() =>
        w.submit(w.admin, "voters:authorize", { electionId: "leader-2026", voters: tooMany })
      )
    ).toBe("INVALID_DATA");
  });

  it("applies a batch completely or not at all", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice);

    expect(code(() => w.authorize(w.bob, w.alice))).toBe("ALREADY_AUTHORIZED");
    expect(code(() => w.authorize(w.bob))).toBe(null);
  });

  it("freezes when voting opens", () => {
    const w = setup();
    w.create();
    w.chain.minePending();

    w.at(3);
    expect(code(() => w.authorize(w.alice))).toBe("ROLL_CLOSED");
  });
});

describe("candidacy", () => {
  it("is open only during the candidacy window", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice, w.bob, w.carol);
    w.chain.minePending();

    w.at(0.5);
    expect(code(() => w.candidate(w.alice, "Too early"))).toBe("CANDIDACY_CLOSED");

    w.at(1);
    expect(code(() => w.candidate(w.alice, "Alice"))).toBe(null);

    w.at(2);
    expect(code(() => w.candidate(w.bob, "Too late"))).toBe("CANDIDACY_CLOSED");
  });

  it("is limited to people on the electoral roll, once each", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice);
    w.chain.minePending();
    w.at(1.5);

    expect(code(() => w.candidate(w.dave, "Dave"))).toBe("NOT_ELIGIBLE");
    expect(code(() => w.candidate(w.alice, ""))).toBe("INVALID_DATA");

    w.candidate(w.alice, "Alice");
    expect(code(() => w.candidate(w.alice, "Alice again"))).toBe("ALREADY_CANDIDATE");
  });
});

describe("voting", () => {
  it("is open only during the voting window", () => {
    const w = runUpToVoting();

    w.at(2.5);
    expect(code(() => w.vote(w.alice, w.alice))).toBe("VOTING_NOT_OPEN");

    w.at(4);
    expect(code(() => w.vote(w.alice, w.alice))).toBe("VOTING_CLOSED");

    w.at(3);
    expect(code(() => w.vote(w.alice, w.alice))).toBe(null);
  });

  it("allows one vote per voter, even for a different candidate and even before mining", () => {
    const w = runUpToVoting();

    w.vote(w.carol, w.alice);

    expect(code(() => w.vote(w.carol, w.bob))).toBe("ALREADY_VOTED");
    expect(code(() => w.vote(w.carol, w.alice))).toBe("ALREADY_VOTED");

    w.chain.minePending();
    expect(code(() => w.vote(w.carol, w.bob))).toBe("ALREADY_VOTED");
  });

  it("refuses people who are not on the roll, and candidates who do not exist", () => {
    const w = runUpToVoting();

    expect(code(() => w.vote(w.dave, w.alice))).toBe("NOT_ELIGIBLE");
    expect(code(() => w.vote(w.alice, w.carol))).toBe("UNKNOWN_CANDIDATE");
    expect(
      code(() => w.submit(w.alice, "vote:cast", { electionId: "leader-2026", candidate: "xyz" }))
    ).toBe("INVALID_DATA");
    expect(
      code(() =>
        w.submit(w.alice, "vote:cast", { electionId: "other-2026", candidate: w.bob.publicKey })
      )
    ).toBe("UNKNOWN_ELECTION");
    expect(
      code(() =>
        w.submit(w.alice, "vote:cast", {
          electionId: "leader-2026",
          candidate: w.bob.publicKey,
          weight: 100
        })
      )
    ).toBe("INVALID_DATA");
    expect(code(() => w.submit(w.alice, "vote:cast", { electionId: "leader-2026" }))).toBe(
      "INVALID_DATA"
    );
    expect(code(() => w.submit(w.alice, "vote:destroy", {}))).toBe("UNKNOWN_TRANSACTION_TYPE");
  });

  it("drops a vote whose window closed before a block was mined", () => {
    const w = runUpToVoting();

    w.at(3.9);
    const tx = w.vote(w.alice, w.alice);

    w.at(4.1);
    expect(w.chain.minePending()).toBeNull();
    expect(w.chain.lastRejected).toEqual([{ id: tx.id, reason: "VOTING_CLOSED" }]);
    expect(w.chain.pending).toHaveLength(0);
    expect(tally(w.chain.state, "leader-2026", w.clock.time).totalVotes).toBe(0);
  });

  it("keeps only what fits when more transactions are waiting than one block holds", () => {
    const w = runUpToVoting();

    w.vote(w.alice, w.alice);
    w.vote(w.bob, w.alice);
    w.vote(w.carol, w.bob);

    expect(w.chain.minePending({ maxTransactions: 2 }).transactions).toHaveLength(2);
    expect(w.chain.pending).toHaveLength(1);
    expect(w.chain.minePending().transactions).toHaveLength(1);
  });
});

describe("a node that does not trust the sender", () => {
  const rulesFor = (w) => createElectionRules({ authorities: [w.admin.publicKey] });

  const forgeBlock = (w, transactions, timestamp) =>
    mineBlock({
      index: w.chain.last.index + 1,
      previousHash: w.chain.last.hash,
      transactions,
      difficulty: 2,
      timestamp
    });

  it("rejects a block containing a second vote from the same voter", () => {
    const w = runUpToVoting();
    w.vote(w.alice, w.alice);
    w.chain.minePending();

    const second = signTransaction(w.alice, {
      type: "vote:cast",
      data: { electionId: "leader-2026", candidate: w.bob.publicKey }
    });
    const forged = [...w.chain.chain, forgeBlock(w, [second], w.clock.time)];

    expect(
      Blockchain.validate(forged, { minDifficulty: 2, now: w.clock.time, rules: rulesFor(w) })
    ).toMatchObject({
      valid: false,
      reason: "RULE_VIOLATION",
      detail: "ALREADY_VOTED"
    });
  });

  it("rejects a block containing a vote from someone who is not on the roll", () => {
    const w = runUpToVoting();

    const stuffing = signTransaction(w.dave, {
      type: "vote:cast",
      data: { electionId: "leader-2026", candidate: w.alice.publicKey }
    });
    const forged = [...w.chain.chain, forgeBlock(w, [stuffing], w.clock.time)];

    expect(
      Blockchain.validate(forged, { minDifficulty: 2, now: w.clock.time, rules: rulesFor(w) })
        .detail
    ).toBe("NOT_ELIGIBLE");
  });

  it("uses the block's time, not any time the transaction claims", () => {
    const w = runUpToVoting();

    const late = signTransaction(w.alice, {
      type: "vote:cast",
      data: { electionId: "leader-2026", candidate: w.alice.publicKey }
    });
    const forged = [...w.chain.chain, forgeBlock(w, [late], T0 + 4 * HOUR + 1)];

    expect(
      Blockchain.validate(forged, { minDifficulty: 2, now: T0 + 5 * HOUR, rules: rulesFor(w) })
        .detail
    ).toBe("VOTING_CLOSED");
  });

  it("rejects a block created by someone who is not an authority", () => {
    const w = setup();

    const fake = signTransaction(w.eve, {
      type: "election:create",
      data: { electionId: "fake-2026", title: "Fake", ...SCHEDULE }
    });
    const forged = [...w.chain.chain, forgeBlock(w, [fake], T0)];

    expect(
      Blockchain.validate(forged, { minDifficulty: 2, now: T0, rules: rulesFor(w) }).detail
    ).toBe("NOT_AUTHORIZED");
  });

  it("switches to a longer chain only if that chain also follows the rules", () => {
    const honest = runUpToVoting();
    honest.vote(honest.alice, honest.alice);
    honest.chain.minePending();

    const rival = [...honest.chain.chain];
    const bad = signTransaction(honest.alice, {
      type: "vote:cast",
      data: { electionId: "leader-2026", candidate: honest.bob.publicKey }
    });
    rival.push(forgeBlock(honest, [bad], honest.clock.time));
    rival.push(
      mineBlock({
        index: rival.length,
        previousHash: rival[rival.length - 1].hash,
        transactions: [],
        difficulty: 2,
        timestamp: honest.clock.time
      })
    );

    const result = honest.chain.replaceChain(rival);

    expect(result).toMatchObject({
      replaced: false,
      reason: "RULE_VIOLATION",
      detail: "ALREADY_VOTED"
    });
    expect(honest.chain.chain).toHaveLength(4);
    expect(tally(honest.chain.state, "leader-2026", honest.clock.time).totalVotes).toBe(1);
  });

  it("adopts a valid longer chain and rebuilds its state from it", () => {
    const a = runUpToVoting();

    const nodeB = new Blockchain({ difficulty: 2, rules: rulesFor(a), now: () => a.clock.time });
    expect(nodeB.replaceChain(structuredClone(a.chain.chain))).toEqual({ replaced: true });
    expect(tally(nodeB.state, "leader-2026", a.clock.time).totalVotes).toBe(0);

    a.vote(a.alice, a.bob);
    a.chain.minePending();

    expect(nodeB.replaceChain(structuredClone(a.chain.chain))).toEqual({ replaced: true });
    expect(tally(nodeB.state, "leader-2026", a.clock.time).totalVotes).toBe(1);
    expect(nodeB.chain).toHaveLength(a.chain.chain.length);
  });
});

describe("setting up the rules", () => {
  it("refuses to start without authorities", () => {
    expect(() => createElectionRules({ authorities: [] })).toThrow("authorities");
    expect(() => createElectionRules({ authorities: ["nope"] })).toThrow("authorities");
  });
});
