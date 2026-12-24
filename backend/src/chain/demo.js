import { Blockchain } from "./blockchain.js";
import { createIdentity, signTransaction } from "./transaction.js";
import { mineBlock } from "./block.js";

const DIFFICULTY = 4;
const alice = createIdentity();
const bob = createIdentity();

const chain = new Blockchain({ difficulty: DIFFICULTY });

chain.addTransaction(signTransaction(alice, { type: "note", data: { text: "hello" } }));
chain.addTransaction(signTransaction(bob, { type: "note", data: { text: "world" } }));

console.time("mine block 1");
const block1 = chain.minePending();
console.timeEnd("mine block 1");

chain.addTransaction(signTransaction(alice, { type: "note", data: { text: "second block" } }));
chain.minePending();
chain.addTransaction(signTransaction(bob, { type: "note", data: { text: "third block" } }));
chain.minePending();

const check = (blocks) => Blockchain.validate(blocks, { minDifficulty: DIFFICULTY });

console.log("block 1 hash :", block1.hash, `(nonce ${block1.nonce})`);
console.log("honest chain :", check(chain.chain));

let copy = structuredClone(chain.chain);
copy[1].transactions[0].data.text = "forged";
console.log("\n1. edit a transaction          :", check(copy));

copy = structuredClone(chain.chain);
copy[1].transactions.pop();
console.log("2. delete a transaction        :", check(copy));

copy = structuredClone(chain.chain);
copy[1] = mineBlock({ ...copy[1], transactions: copy[1].transactions.slice(0, 1) });
console.log("3. delete + re-mine block 1    :", check(copy));

copy = structuredClone(chain.chain);
copy[1] = mineBlock({ ...copy[1], transactions: copy[1].transactions.slice(0, 1) });
console.time("   re-mining 3 blocks");
for (let i = 2; i < copy.length; i++) {
  copy[i] = mineBlock({ ...copy[i], previousHash: copy[i - 1].hash });
}
console.timeEnd("   re-mining 3 blocks");
console.log("4. delete + re-mine EVERYTHING :", check(copy));
