import { describe, it, expect } from "vitest";
import { sha256, canonical } from "../src/chain/hash.js";
import { merkleRoot, merkleProof, verifyProof } from "../src/chain/merkle.js";
import { createIdentity, signTransaction, verifyTransaction } from "../src/chain/transaction.js";
import { mineBlock, hashHeader, meetsDifficulty, createGenesisBlock } from "../src/chain/block.js";
import { Blockchain } from "../src/chain/blockchain.js";

const DIFFICULTY = 2;

const note = (identity, text) => signTransaction(identity, { type: "note", data: { text } });

const buildChain = (identity, texts) => {
  const chain = new Blockchain({ difficulty: DIFFICULTY });

  for (const text of texts) {
    chain.addTransaction(note(identity, text));
    chain.minePending();
  }

  return chain;
};

describe("hashing", () => {
  it("matches the published SHA-256 test vector", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("gives the same text whatever order the keys were written in", () => {
    expect(canonical({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe(
      canonical({ a: [2, { c: 3, d: 4 }], b: 1 })
    );
  });

  it("refuses values that JSON cannot represent faithfully", () => {
    expect(() => canonical({ a: undefined })).toThrow("Cannot hash");
    expect(() => canonical(NaN)).toThrow("Cannot hash");
  });

  it("changes completely when one character changes (avalanche)", () => {
    const a = sha256("hello");
    const b = sha256("hellp");
    const differing = [...a].filter((char, i) => char !== b[i]).length;

    expect(differing).toBeGreaterThan(40);
  });
});

describe("Merkle tree", () => {
  const items = (n) => Array.from({ length: n }, (_, i) => `tx-${i}`);

  it("changes the root when any item changes, is added, or the order changes", () => {
    const base = merkleRoot(items(5));

    expect(merkleRoot(["tx-0", "tx-1", "XX", "tx-3", "tx-4"])).not.toBe(base);
    expect(merkleRoot(items(6))).not.toBe(base);
    expect(merkleRoot(items(5).reverse())).not.toBe(base);
  });

  it("proves every item for every tree size, including odd ones", () => {
    for (let n = 1; n <= 17; n++) {
      const list = items(n);
      const root = merkleRoot(list);

      for (let i = 0; i < n; i++) {
        expect(verifyProof(list[i], merkleProof(list, i), root)).toBe(true);
      }
    }
  });

  it("keeps proofs logarithmic: 1024 items need only 10 hashes", () => {
    expect(merkleProof(items(1024), 500)).toHaveLength(10);
  });

  it("rejects a wrong item, a wrong root, and a tampered path", () => {
    const list = items(8);
    const root = merkleRoot(list);
    const proof = merkleProof(list, 3);

    expect(verifyProof("tx-999", proof, root)).toBe(false);
    expect(verifyProof("tx-3", proof, sha256("another root"))).toBe(false);

    const swapped = proof.map((step, i) => (i === 0 ? { ...step, hash: sha256("evil") } : step));
    expect(verifyProof("tx-3", swapped, root)).toBe(false);

    const wrongSide = proof.map((step, i) =>
      i === 0 ? { ...step, side: step.side === "left" ? "right" : "left" } : step
    );
    expect(verifyProof("tx-3", wrongSide, root)).toBe(false);
  });

  it("does not let two different lists share a root (no duplicate-last-leaf trick)", () => {
    expect(merkleRoot(["a", "b", "c"])).not.toBe(merkleRoot(["a", "b", "c", "c"]));
  });

  it("handles the empty list and out-of-range proofs", () => {
    expect(merkleRoot([])).toBe(sha256("empty"));
    expect(() => merkleProof(["a"], 1)).toThrow(RangeError);
  });
});

describe("signed transactions", () => {
  it("verifies a transaction signed by its sender", () => {
    const alice = createIdentity();
    const tx = note(alice, "hi");

    expect(tx.from).toBe(alice.publicKey);
    expect(verifyTransaction(tx)).toBe(true);
  });

  it("rejects any change to the content", () => {
    const tx = note(createIdentity(), "hi");

    expect(verifyTransaction({ ...tx, data: { text: "forged" } })).toBe(false);
    expect(verifyTransaction({ ...tx, type: "other" })).toBe(false);
  });

  it("rejects a transaction claiming to be from someone else", () => {
    const alice = createIdentity();
    const mallory = createIdentity();
    const tx = note(mallory, "I am Alice");

    expect(verifyTransaction({ ...tx, from: alice.publicKey })).toBe(false);
  });

  it("rejects an id that does not match the content, and malformed input", () => {
    const tx = note(createIdentity(), "hi");

    expect(verifyTransaction({ ...tx, id: sha256("whatever") })).toBe(false);
    expect(verifyTransaction({ ...tx, signature: "00".repeat(64) })).toBe(false);
    expect(verifyTransaction(null)).toBe(false);
    expect(verifyTransaction({})).toBe(false);
    expect(verifyTransaction({ ...tx, from: "nothex" })).toBe(false);
  });

  it("gives two identical messages different ids", () => {
    const alice = createIdentity();

    expect(note(alice, "same").id).not.toBe(note(alice, "same").id);
  });
});

describe("proof of work", () => {
  it("finds a hash with the required zeros and recomputes to the same hash", () => {
    const block = mineBlock({
      index: 1,
      previousHash: createGenesisBlock().hash,
      transactions: [],
      difficulty: 3
    });

    expect(block.hash.startsWith("000")).toBe(true);
    expect(hashHeader(block)).toBe(block.hash);
    expect(meetsDifficulty(block.hash, 3)).toBe(true);
  });

  it("stops being valid the moment anything in the header changes", () => {
    const block = mineBlock({
      index: 1,
      previousHash: createGenesisBlock().hash,
      transactions: [],
      difficulty: 3
    });

    expect(hashHeader({ ...block, nonce: block.nonce + 1 })).not.toBe(block.hash);
    expect(hashHeader({ ...block, timestamp: block.timestamp + 1 })).not.toBe(block.hash);
  });

  it("has the same genesis block on every machine", () => {
    expect(createGenesisBlock()).toEqual(createGenesisBlock());
  });
});

describe("blockchain", () => {
  it("accepts signed transactions, mines them, and validates", () => {
    const chain = buildChain(createIdentity(), ["one", "two", "three"]);

    expect(chain.chain).toHaveLength(4);
    expect(chain.isValid()).toBe(true);
    expect(chain.pending).toHaveLength(0);
  });

  it("rejects forged and duplicate transactions", () => {
    const alice = createIdentity();
    const chain = new Blockchain({ difficulty: DIFFICULTY });
    const tx = note(alice, "once");

    expect(() => chain.addTransaction({ ...tx, data: { text: "forged" } })).toThrow(
      "INVALID_TRANSACTION"
    );

    chain.addTransaction(tx);
    expect(() => chain.addTransaction(tx)).toThrow("DUPLICATE_TRANSACTION");

    chain.minePending();
    expect(() => chain.addTransaction(tx)).toThrow("DUPLICATE_TRANSACTION");
  });

  it("detects each kind of tampering, with the reason", () => {
    const chain = buildChain(createIdentity(), ["one", "two", "three"]);
    const check = (blocks) => Blockchain.validate(blocks, { minDifficulty: DIFFICULTY });

    let copy = structuredClone(chain.chain);
    copy[1].transactions[0].data.text = "forged";
    expect(check(copy)).toEqual({ valid: false, index: 1, reason: "INVALID_TRANSACTION" });

    copy = structuredClone(chain.chain);
    copy[1].transactions = [];
    expect(check(copy)).toEqual({ valid: false, index: 1, reason: "BAD_MERKLE_ROOT" });

    copy = structuredClone(chain.chain);
    copy[2].nonce += 1;
    expect(check(copy).reason).toMatch(/BAD_HASH|NO_PROOF_OF_WORK/);

    copy = structuredClone(chain.chain);
    copy[1] = mineBlock({ ...copy[1], transactions: [] });
    expect(check(copy)).toEqual({ valid: false, index: 2, reason: "BROKEN_LINK" });

    copy = structuredClone(chain.chain);
    copy[0].timestamp = 1;
    expect(check(copy).reason).toBe("BAD_GENESIS");
  });

  it("rejects blocks that skip the work, a repeated transaction, and bad timestamps", () => {
    const alice = createIdentity();
    const chain = buildChain(alice, ["one"]);

    const easy = structuredClone(chain.chain);
    easy[1] = mineBlock({ ...easy[1], difficulty: 0 });
    expect(Blockchain.validate(easy, { minDifficulty: DIFFICULTY }).reason).toBe(
      "DIFFICULTY_TOO_LOW"
    );

    const repeated = structuredClone(chain.chain);
    repeated.push(
      mineBlock({
        index: 2,
        previousHash: repeated[1].hash,
        transactions: repeated[1].transactions,
        difficulty: DIFFICULTY
      })
    );
    expect(Blockchain.validate(repeated, { minDifficulty: DIFFICULTY }).reason).toBe(
      "DUPLICATE_TRANSACTION"
    );

    const future = structuredClone(chain.chain);
    future[1] = mineBlock({ ...future[1], timestamp: Date.now() + 24 * 60 * 60 * 1000 });
    expect(Blockchain.validate(future, { minDifficulty: DIFFICULTY }).reason).toBe(
      "TIME_IN_FUTURE"
    );
  });

  it("switches only to a valid chain with more work", () => {
    const alice = createIdentity();
    const mine = buildChain(alice, ["one", "two"]);
    const longer = buildChain(createIdentity(), ["a", "b", "c"]);
    const shorter = buildChain(createIdentity(), ["x"]);

    expect(mine.replaceChain(shorter.chain)).toEqual({
      replaced: false,
      reason: "NOT_ENOUGH_WORK"
    });
    expect(mine.replaceChain(structuredClone(mine.chain))).toEqual({
      replaced: false,
      reason: "NOT_ENOUGH_WORK"
    });

    const broken = structuredClone(longer.chain);
    broken[1].transactions[0].data.text = "forged";
    expect(mine.replaceChain(broken)).toEqual({ replaced: false, reason: "INVALID_TRANSACTION" });

    expect(mine.replaceChain(longer.chain)).toEqual({ replaced: true });
    expect(mine.chain).toHaveLength(4);
  });

  it("measures work, not length: a few hard blocks beat many easy ones", () => {
    const hard = new Blockchain({ difficulty: 3 });
    hard.addTransaction(note(createIdentity(), "hard"));
    hard.minePending();

    const easy = new Blockchain({ difficulty: 1 });
    for (let i = 0; i < 4; i++) {
      easy.addTransaction(note(createIdentity(), `easy ${i}`));
      easy.minePending();
    }

    const node = new Blockchain({ difficulty: 1 });
    expect(node.replaceChain(easy.chain)).toEqual({ replaced: true });
    expect(node.replaceChain(hard.chain)).toEqual({ replaced: true });
  });

  it("drops pending transactions that the new chain already contains", () => {
    const alice = createIdentity();
    const tx = note(alice, "shared");

    const mine = new Blockchain({ difficulty: DIFFICULTY });
    mine.addTransaction(tx);

    const theirs = new Blockchain({ difficulty: DIFFICULTY });
    theirs.addTransaction(tx);
    theirs.minePending();

    expect(mine.replaceChain(theirs.chain)).toEqual({ replaced: true });
    expect(mine.pending).toHaveLength(0);
    expect(() => mine.addTransaction(tx)).toThrow("DUPLICATE_TRANSACTION");
  });

  it("proves a transaction is in the chain with a short Merkle proof", () => {
    const alice = createIdentity();
    const chain = new Blockchain({ difficulty: DIFFICULTY });
    const txs = Array.from({ length: 5 }, (_, i) => note(alice, `msg ${i}`));
    txs.forEach((tx) => chain.addTransaction(tx));
    chain.minePending();

    const proof = chain.getInclusionProof(txs[3].id);

    expect(proof.blockIndex).toBe(1);
    expect(Blockchain.verifyInclusion(txs[3].id, proof)).toBe(true);
    expect(Blockchain.verifyInclusion(txs[2].id, proof)).toBe(false);
    expect(chain.getInclusionProof(sha256("unknown"))).toBeNull();
  });
});
