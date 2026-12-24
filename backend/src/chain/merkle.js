import { sha256 } from "./hash.js";

const leafHash = (item) => sha256(`leaf:${item}`);
const nodeHash = (left, right) => sha256(`node:${left}${right}`);

const EMPTY_ROOT = sha256("empty");

const nextLevel = (level) => {
  const parents = [];

  for (let i = 0; i < level.length; i += 2) {
    parents.push(i + 1 < level.length ? nodeHash(level[i], level[i + 1]) : level[i]);
  }

  return parents;
};

export const merkleRoot = (items) => {
  if (items.length === 0) return EMPTY_ROOT;

  let level = items.map(leafHash);

  while (level.length > 1) level = nextLevel(level);

  return level[0];
};

export const merkleProof = (items, index) => {
  if (!Number.isInteger(index) || index < 0 || index >= items.length) {
    throw new RangeError("index out of range");
  }

  let level = items.map(leafHash);
  let position = index;
  const proof = [];

  while (level.length > 1) {
    const isRight = position % 2 === 1;
    const siblingIndex = isRight ? position - 1 : position + 1;

    if (siblingIndex < level.length) {
      proof.push({ hash: level[siblingIndex], side: isRight ? "left" : "right" });
    }

    level = nextLevel(level);
    position = Math.floor(position / 2);
  }

  return proof;
};

export const verifyProof = (item, proof, root) => {
  let hash = leafHash(item);

  for (const step of proof) {
    if (step.side === "left") hash = nodeHash(step.hash, hash);
    else if (step.side === "right") hash = nodeHash(hash, step.hash);
    else return false;
  }

  return hash === root;
};
