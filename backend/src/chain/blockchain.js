import { createGenesisBlock, hashHeader, meetsDifficulty, mineBlock, rootOf } from "./block.js";
import { canonical } from "./hash.js";
import { merkleProof, verifyProof } from "./merkle.js";
import { verifyTransaction } from "./transaction.js";

const MAX_FUTURE_MS = 2 * 60 * 60 * 1000;

const workOf = (chain) =>
  chain.reduce((total, block) => total + 16n ** BigInt(block.difficulty), 0n);

export class Blockchain {
  constructor({ difficulty = 3, rules = null, now = () => Date.now() } = {}) {
    this.difficulty = difficulty;
    this.rules = rules;
    this.now = now;
    this.chain = [createGenesisBlock()];
    this.pending = [];
    this.knownIds = new Set();
    this.state = rules ? rules.initialState() : null;
    this.lastRejected = [];
  }

  get last() {
    return this.chain[this.chain.length - 1];
  }

  projectedState() {
    const trial = structuredClone(this.state);

    for (const tx of this.pending) {
      try {
        this.rules.apply(trial, tx, { blockTime: this.now() });
      } catch {
        continue;
      }
    }

    return trial;
  }

  addTransaction(tx) {
    if (!verifyTransaction(tx)) throw new Error("INVALID_TRANSACTION");
    if (this.knownIds.has(tx.id)) throw new Error("DUPLICATE_TRANSACTION");

    if (this.rules) this.rules.apply(this.projectedState(), tx, { blockTime: this.now() });

    this.pending.push(tx);
    this.knownIds.add(tx.id);

    return tx.id;
  }

  minePending({ maxTransactions = 100 } = {}) {
    const timestamp = Math.max(this.now(), this.last.timestamp);

    const working = this.rules ? structuredClone(this.state) : null;
    const included = [];
    const rejected = [];
    let processed = 0;

    for (const tx of this.pending) {
      if (included.length >= maxTransactions) break;

      processed += 1;

      if (!this.rules) {
        included.push(tx);
        continue;
      }

      try {
        this.rules.apply(working, tx, { blockTime: timestamp });
        included.push(tx);
      } catch (error) {
        rejected.push({ id: tx.id, reason: error.message });
      }
    }

    this.lastRejected = rejected;

    this.pending = this.pending.slice(processed);
    for (const { id } of rejected) this.knownIds.delete(id);

    if (included.length === 0) return null;

    const block = mineBlock({
      index: this.last.index + 1,
      previousHash: this.last.hash,
      transactions: included,
      difficulty: this.difficulty,
      timestamp
    });

    this.chain.push(block);
    this.state = working;

    return block;
  }

  static validate(chain, { minDifficulty = 1, now = Date.now(), rules = null } = {}) {
    const genesis = createGenesisBlock();

    if (!Array.isArray(chain) || chain.length === 0 || canonical(chain[0]) !== canonical(genesis)) {
      return { valid: false, index: 0, reason: "BAD_GENESIS" };
    }

    const seen = new Set();
    const state = rules ? rules.initialState() : null;

    for (let i = 1; i < chain.length; i++) {
      const block = chain[i];
      const previous = chain[i - 1];
      const fail = (reason, detail) => ({
        valid: false,
        index: i,
        reason,
        ...(detail ? { detail } : {})
      });

      if (block.index !== i) return fail("BAD_INDEX");
      if (block.previousHash !== previous.hash) return fail("BROKEN_LINK");
      if (block.timestamp < previous.timestamp) return fail("TIME_WENT_BACKWARDS");
      if (block.timestamp > now + MAX_FUTURE_MS) return fail("TIME_IN_FUTURE");
      if (block.difficulty < minDifficulty) return fail("DIFFICULTY_TOO_LOW");
      if (block.hash !== hashHeader(block)) return fail("BAD_HASH");
      if (!meetsDifficulty(block.hash, block.difficulty)) return fail("NO_PROOF_OF_WORK");
      if (block.merkleRoot !== rootOf(block.transactions)) return fail("BAD_MERKLE_ROOT");

      for (const tx of block.transactions) {
        if (!verifyTransaction(tx)) return fail("INVALID_TRANSACTION");
        if (seen.has(tx.id)) return fail("DUPLICATE_TRANSACTION");
        seen.add(tx.id);

        if (rules) {
          try {
            rules.apply(state, tx, { blockTime: block.timestamp });
          } catch (error) {
            return fail("RULE_VIOLATION", error.message);
          }
        }
      }
    }

    return { valid: true, state };
  }

  isValid() {
    return Blockchain.validate(this.chain, {
      minDifficulty: this.difficulty,
      now: this.now(),
      rules: this.rules
    }).valid;
  }

  replaceChain(candidate) {
    const result = Blockchain.validate(candidate, {
      minDifficulty: this.difficulty,
      now: this.now(),
      rules: this.rules
    });

    if (!result.valid)
      return {
        replaced: false,
        reason: result.reason,
        ...(result.detail ? { detail: result.detail } : {})
      };
    if (workOf(candidate) <= workOf(this.chain))
      return { replaced: false, reason: "NOT_ENOUGH_WORK" };

    this.chain = candidate;
    this.state = result.state;

    const confirmed = new Set(candidate.flatMap((block) => block.transactions.map((tx) => tx.id)));
    this.pending = this.pending.filter((tx) => !confirmed.has(tx.id));
    this.knownIds = new Set([...confirmed, ...this.pending.map((tx) => tx.id)]);

    return { replaced: true };
  }

  getInclusionProof(transactionId) {
    for (const block of this.chain) {
      const index = block.transactions.findIndex((tx) => tx.id === transactionId);

      if (index !== -1) {
        return {
          blockIndex: block.index,
          merkleRoot: block.merkleRoot,
          proof: merkleProof(
            block.transactions.map((tx) => tx.id),
            index
          )
        };
      }
    }

    return null;
  }

  static verifyInclusion(transactionId, { proof, merkleRoot }) {
    return verifyProof(transactionId, proof, merkleRoot);
  }
}
