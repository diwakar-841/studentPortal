import { canonical, sha256 } from "./hash.js";
import { merkleRoot } from "./merkle.js";

export const ZERO_HASH = "0".repeat(64);

export const hashHeader = ({
  index,
  previousHash,
  timestamp,
  merkleRoot: root,
  difficulty,
  nonce
}) => sha256(canonical({ index, previousHash, timestamp, merkleRoot: root, difficulty, nonce }));

export const meetsDifficulty = (hash, difficulty) => hash.startsWith("0".repeat(difficulty));

export const rootOf = (transactions) => merkleRoot(transactions.map((tx) => tx.id));

export const mineBlock = ({
  index,
  previousHash,
  transactions,
  difficulty,
  timestamp = Date.now()
}) => {
  const header = {
    index,
    previousHash,
    timestamp,
    merkleRoot: rootOf(transactions),
    difficulty,
    nonce: 0
  };

  let hash = hashHeader(header);

  while (!meetsDifficulty(hash, difficulty)) {
    header.nonce += 1;
    hash = hashHeader(header);
  }

  return { ...header, hash, transactions };
};

export const createGenesisBlock = () => {
  const header = {
    index: 0,
    previousHash: ZERO_HASH,
    timestamp: 0,
    merkleRoot: merkleRoot([]),
    difficulty: 0,
    nonce: 0
  };

  return { ...header, hash: hashHeader(header), transactions: [] };
};
