import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { Blockchain } from "../src/chain/blockchain.js";
import { mineBlock } from "../src/chain/block.js";
import { createIdentity, signTransaction } from "../src/chain/transaction.js";
import { createElectionRules, commitVote, tally } from "../src/chain/election.js";
import {
  generateIssuerKey,
  ballotTokenMessage,
  blindMessage,
  unblind,
  createTokenIssuer
} from "../src/chain/blind.js";

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 1);
const ID = "leader-2026";

const SCHEDULE = {
  candidacyStart: T0 + 1 * HOUR,
  candidacyEnd: T0 + 2 * HOUR,
  votingStart: T0 + 3 * HOUR,
  votingEnd: T0 + 4 * HOUR,
  revealEnd: T0 + 5 * HOUR
};

const issuerKey = generateIssuerKey();

const code = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.message;
  }

  return null;
};

const setup = () => {
  const clock = { time: T0 };
  const admin = createIdentity();
  const [alice, bob, carol, dave] = Array.from({ length: 4 }, createIdentity);
  const issuer = createTokenIssuer(issuerKey);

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
    submit(admin, "election:create-private", {
      electionId: ID,
      title: "Student Leader",
      ...SCHEDULE,
      tokenKey: issuerKey.tokenKey,
      ...overrides
    });

  const authorize = (...people) =>
    submit(admin, "voters:authorize", { electionId: ID, voters: people.map((p) => p.publicKey) });
  const candidate = (person, name) =>
    submit(person, "candidate:register", { electionId: ID, name });
  const declareIssued = (...people) =>
    submit(admin, "tokens:issue", { electionId: ID, voters: people.map((p) => p.publicKey) });

  const getBallot = (voter, issuerToUse = issuer, electionId = ID) => {
    const ballot = createIdentity();
    const message = ballotTokenMessage(electionId, ballot.publicKey);
    const { blinded, secret } = blindMessage(issuerKey.tokenKey, message);
    const token = unblind(
      issuerKey.tokenKey,
      message,
      issuerToUse.issue(voter.publicKey, blinded),
      secret
    );

    return { ballot, token };
  };

  const commit = ({ ballot, token }, forPerson, salt = randomBytes(32).toString("hex")) => {
    const commitment = commitVote({ electionId: ID, candidate: forPerson.publicKey, salt });
    const tx = submit(ballot, "ballot:commit", { electionId: ID, commitment, token });

    return { tx, salt };
  };

  const reveal = (ballot, forPerson, salt) =>
    submit(ballot, "ballot:reveal", { electionId: ID, candidate: forPerson.publicKey, salt });

  return {
    clock,
    admin,
    alice,
    bob,
    carol,
    dave,
    issuer,
    chain,
    submit,
    at,
    create,
    authorize,
    candidate,
    declareIssued,
    getBallot,
    commit,
    reveal
  };
};

const runUpToVoting = () => {
  const w = setup();

  w.create();
  w.authorize(w.alice, w.bob, w.carol);
  w.chain.minePending();

  w.at(1.5);
  w.candidate(w.alice, "Alice");
  w.candidate(w.bob, "Bob");
  w.chain.minePending();

  w.at(2.5);
  w.ballots = { alice: w.getBallot(w.alice), bob: w.getBallot(w.bob), carol: w.getBallot(w.carol) };
  w.declareIssued(w.alice, w.bob, w.carol);
  w.chain.minePending();

  w.at(3.5);

  return w;
};

describe("a complete private election", () => {
  it("counts sealed ballots only after they are opened, and nothing on the chain names the voter", () => {
    const w = runUpToVoting();

    const a = w.commit(w.ballots.alice, w.alice);
    const b = w.commit(w.ballots.bob, w.alice);
    const c = w.commit(w.ballots.carol, w.bob);
    w.chain.minePending();

    const during = tally(w.chain.state, ID, w.clock.time);
    expect(during).toMatchObject({
      committed: 3,
      tokensIssued: 3,
      totalVotes: 0,
      winner: null,
      finished: false
    });
    expect(during.results.map((r) => r.votes)).toEqual([0, 0]);

    w.at(4.5);
    w.reveal(w.ballots.alice.ballot, w.alice, a.salt);
    w.reveal(w.ballots.bob.ballot, w.alice, b.salt);
    w.reveal(w.ballots.carol.ballot, w.bob, c.salt);
    w.chain.minePending();

    w.at(5.5);
    const result = tally(w.chain.state, ID, w.clock.time);

    expect(result.finished).toBe(true);
    expect(result.winner.name).toBe("Alice");
    expect(result.results.map((r) => [r.name, r.votes])).toEqual([
      ["Alice", 2],
      ["Bob", 1]
    ]);
    expect(result).toMatchObject({ totalVotes: 3, committed: 3, unrevealed: 0, tokensIssued: 3 });

    const rollKeys = Object.keys(w.chain.state.elections[ID].voters);
    const ballotTxs = w.chain.chain
      .flatMap((block) => block.transactions)
      .filter((tx) => tx.type.startsWith("ballot:"));

    expect(ballotTxs).toHaveLength(6);
    for (const tx of ballotTxs) {
      expect(rollKeys.includes(tx.from)).toBe(false);
      expect(JSON.stringify(tx).includes(w.carol.publicKey)).toBe(false);
    }

    const replay = Blockchain.validate(w.chain.chain, {
      minDifficulty: 2,
      now: w.clock.time,
      rules: createElectionRules({ authorities: [w.admin.publicKey] })
    });
    expect(replay.valid).toBe(true);
    expect(tally(replay.state, ID, w.clock.time)).toEqual(result);
  });

  it("does not count ballots that were never opened", () => {
    const w = runUpToVoting();

    const a = w.commit(w.ballots.alice, w.alice);
    w.commit(w.ballots.bob, w.bob);
    w.chain.minePending();

    w.at(4.5);
    w.reveal(w.ballots.alice.ballot, w.alice, a.salt);
    w.chain.minePending();

    w.at(6);
    const result = tally(w.chain.state, ID, w.clock.time);

    expect(result).toMatchObject({ committed: 2, totalVotes: 1, unrevealed: 1 });
    expect(result.winner.name).toBe("Alice");
  });

  it("reports a tie rather than choosing", () => {
    const w = runUpToVoting();

    const a = w.commit(w.ballots.alice, w.alice);
    const b = w.commit(w.ballots.bob, w.bob);
    w.chain.minePending();

    w.at(4.5);
    w.reveal(w.ballots.alice.ballot, w.alice, a.salt);
    w.reveal(w.ballots.bob.ballot, w.bob, b.salt);
    w.chain.minePending();

    w.at(6);
    expect(tally(w.chain.state, ID, w.clock.time)).toMatchObject({ tied: true, winner: null });
  });
});

describe("creating a private election", () => {
  it("needs a valid issuer key and a reveal window after voting", () => {
    const w = setup();

    expect(code(() => w.create({ tokenKey: { n: "00", e: "010001" } }))).toBe("INVALID_DATA");
    expect(code(() => w.create({ tokenKey: null }))).toBe("INVALID_DATA");
    expect(code(() => w.create({ revealEnd: SCHEDULE.votingEnd }))).toBe("INVALID_SCHEDULE");
    expect(code(() => w.create({ revealEnd: "later" }))).toBe("INVALID_DATA");
    expect(code(() => w.create({ unexpected: true }))).toBe("INVALID_DATA");
    expect(code(() => w.create())).toBe(null);
  });

  it("keeps the two kinds of election apart", () => {
    const w = runUpToVoting();

    const stray = w.getBallot(w.alice, createTokenIssuer(issuerKey));
    expect(
      code(() => w.submit(w.alice, "vote:cast", { electionId: ID, candidate: w.bob.publicKey }))
    ).toBe("WRONG_ELECTION_TYPE");

    const open = setup();
    open.submit(open.admin, "election:create", {
      electionId: ID,
      title: "Open",
      candidacyStart: SCHEDULE.candidacyStart,
      candidacyEnd: SCHEDULE.candidacyEnd,
      votingStart: SCHEDULE.votingStart,
      votingEnd: SCHEDULE.votingEnd
    });
    open.chain.minePending();
    open.at(3.5);

    const commitment = commitVote({
      electionId: ID,
      candidate: w.bob.publicKey,
      salt: "11".repeat(32)
    });
    expect(
      code(() =>
        open.submit(stray.ballot, "ballot:commit", {
          electionId: ID,
          commitment,
          token: stray.token
        })
      )
    ).toBe("WRONG_ELECTION_TYPE");
  });
});

describe("recording tokens", () => {
  it("is for the authority only, and only for people on the roll, once each", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice);
    w.chain.minePending();

    expect(
      code(() => w.submit(w.alice, "tokens:issue", { electionId: ID, voters: [w.alice.publicKey] }))
    ).toBe("NOT_AUTHORIZED");
    expect(code(() => w.declareIssued(w.dave))).toBe("NOT_ELIGIBLE");
    expect(code(() => w.declareIssued(w.alice))).toBe(null);
    expect(code(() => w.declareIssued(w.alice))).toBe("ALREADY_ISSUED");
  });

  it("closes when voting closes", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice);
    w.chain.minePending();

    w.at(4);
    expect(code(() => w.declareIssued(w.alice))).toBe("TOKEN_WINDOW_CLOSED");
  });
});

describe("casting a sealed ballot", () => {
  it("is open only during the voting window", () => {
    const w = runUpToVoting();

    w.at(2.9);
    expect(code(() => w.commit(w.ballots.alice, w.alice))).toBe("VOTING_NOT_OPEN");

    w.at(4);
    expect(code(() => w.commit(w.ballots.alice, w.alice))).toBe("VOTING_CLOSED");
  });

  it("needs a genuine token for exactly this ballot key and this election", () => {
    const w = runUpToVoting();
    const stranger = createIdentity();
    const commitment = commitVote({
      electionId: ID,
      candidate: w.alice.publicKey,
      salt: "11".repeat(32)
    });
    const submitCommit = (ballot, token) =>
      w.submit(ballot, "ballot:commit", { electionId: ID, commitment, token });

    expect(code(() => submitCommit(stranger, "ab".repeat(256)))).toBe("INVALID_TOKEN");

    expect(code(() => submitCommit(stranger, w.ballots.alice.token))).toBe("INVALID_TOKEN");

    const wrongElection = createIdentity();
    const message = ballotTokenMessage("other-2026", wrongElection.publicKey);
    const { blinded, secret } = blindMessage(issuerKey.tokenKey, message);
    const token = unblind(
      issuerKey.tokenKey,
      message,
      createTokenIssuer(issuerKey).issue("someone", blinded),
      secret
    );
    expect(code(() => submitCommit(wrongElection, token))).toBe("INVALID_TOKEN");

    expect(code(() => submitCommit(stranger, "short"))).toBe("INVALID_DATA");
    expect(
      code(() =>
        w.submit(stranger, "ballot:commit", {
          electionId: ID,
          commitment: "xyz",
          token: w.ballots.alice.token
        })
      )
    ).toBe("INVALID_DATA");
  });

  it("allows one ballot per key, even before the first is mined", () => {
    const w = runUpToVoting();

    w.commit(w.ballots.alice, w.alice);
    expect(code(() => w.commit(w.ballots.alice, w.bob))).toBe("ALREADY_COMMITTED");

    w.chain.minePending();
    expect(code(() => w.commit(w.ballots.alice, w.bob))).toBe("ALREADY_COMMITTED");
  });

  it("refuses a ballot signed with a registered voter's own key", () => {
    const w = runUpToVoting();
    const commitment = commitVote({
      electionId: ID,
      candidate: w.alice.publicKey,
      salt: "11".repeat(32)
    });

    expect(
      code(() =>
        w.submit(w.alice, "ballot:commit", {
          electionId: ID,
          commitment,
          token: w.ballots.alice.token
        })
      )
    ).toBe("BALLOT_KEY_ON_ROLL");
  });

  it("can never exceed the number of recorded tokens", () => {
    const w = setup();
    w.create();
    w.authorize(w.alice, w.bob);
    w.chain.minePending();
    w.at(1.5);
    w.candidate(w.alice, "Alice");
    w.chain.minePending();

    w.at(2.5);
    const honest = w.getBallot(w.alice);
    const secret = w.getBallot(w.bob);
    w.declareIssued(w.alice);
    w.chain.minePending();

    w.at(3.5);
    expect(code(() => w.commit(honest, w.alice))).toBe(null);
    expect(code(() => w.commit(secret, w.alice))).toBe("TOKEN_CAP_EXCEEDED");
  });
});

describe("opening a ballot", () => {
  it("is possible only in the reveal window, by the key that sealed it, with the right salt", () => {
    const w = runUpToVoting();
    const a = w.commit(w.ballots.alice, w.alice);
    w.chain.minePending();

    expect(code(() => w.reveal(w.ballots.alice.ballot, w.alice, a.salt))).toBe("REVEAL_NOT_OPEN");

    w.at(4.5);
    expect(code(() => w.reveal(w.ballots.alice.ballot, w.bob, a.salt))).toBe("COMMITMENT_MISMATCH");
    expect(
      code(() => w.reveal(w.ballots.alice.ballot, w.alice, randomBytes(32).toString("hex")))
    ).toBe("COMMITMENT_MISMATCH");
    expect(code(() => w.reveal(createIdentity(), w.alice, a.salt))).toBe("NO_COMMITMENT");
    expect(
      code(() =>
        w.submit(w.ballots.alice.ballot, "ballot:reveal", {
          electionId: ID,
          candidate: w.alice.publicKey,
          salt: "short"
        })
      )
    ).toBe("INVALID_DATA");

    expect(code(() => w.reveal(w.ballots.alice.ballot, w.alice, a.salt))).toBe(null);
    w.chain.minePending();
    expect(code(() => w.reveal(w.ballots.alice.ballot, w.alice, a.salt))).toBe("ALREADY_REVEALED");

    w.at(5);
    expect(code(() => w.reveal(w.ballots.bob.ballot, w.alice, a.salt))).toBe("REVEAL_CLOSED");
  });

  it("rejects a vote for someone who is not a candidate", () => {
    const w = runUpToVoting();
    const salt = randomBytes(32).toString("hex");
    const sealed = commitVote({ electionId: ID, candidate: w.carol.publicKey, salt });

    w.submit(w.ballots.carol.ballot, "ballot:commit", {
      electionId: ID,
      commitment: sealed,
      token: w.ballots.carol.token
    });
    w.chain.minePending();

    w.at(4.5);
    expect(code(() => w.reveal(w.ballots.carol.ballot, w.carol, salt))).toBe("UNKNOWN_CANDIDATE");
  });
});

describe("a node that does not trust the sender", () => {
  const rulesFor = (w) => createElectionRules({ authorities: [w.admin.publicKey] });

  const forge = (w, transactions, timestamp) =>
    mineBlock({
      index: w.chain.last.index + 1,
      previousHash: w.chain.last.hash,
      transactions,
      difficulty: 2,
      timestamp
    });

  it("rejects a block with a ballot that carries a forged token", () => {
    const w = runUpToVoting();
    const attacker = createIdentity();
    const commitment = commitVote({
      electionId: ID,
      candidate: w.alice.publicKey,
      salt: "11".repeat(32)
    });
    const fake = signTransaction(attacker, {
      type: "ballot:commit",
      data: { electionId: ID, commitment, token: "cd".repeat(256) }
    });

    const result = Blockchain.validate([...w.chain.chain, forge(w, [fake], w.clock.time)], {
      minDifficulty: 2,
      now: w.clock.time,
      rules: rulesFor(w)
    });

    expect(result).toMatchObject({
      valid: false,
      reason: "RULE_VIOLATION",
      detail: "INVALID_TOKEN"
    });
  });

  it("rejects a block that opens a ballot with a different vote than the one sealed", () => {
    const w = runUpToVoting();
    const a = w.commit(w.ballots.alice, w.alice);
    w.chain.minePending();
    w.at(4.5);

    const switched = signTransaction(w.ballots.alice.ballot, {
      type: "ballot:reveal",
      data: { electionId: ID, candidate: w.bob.publicKey, salt: a.salt }
    });
    const result = Blockchain.validate([...w.chain.chain, forge(w, [switched], w.clock.time)], {
      minDifficulty: 2,
      now: w.clock.time,
      rules: rulesFor(w)
    });

    expect(result.detail).toBe("COMMITMENT_MISMATCH");
  });
});
