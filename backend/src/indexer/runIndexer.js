import "dotenv/config";
import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import ChainEvent from "../model/chainEventModel.js";
import IndexedBlock from "../model/indexedBlockModel.js";
import { createIndexer } from "./indexer.js";
import { createEthersSource } from "./ethersSource.js";
import { createMongoStore } from "./mongoStore.js";
import { createChangePublisher } from "./changeFeed.js";

const required = (name) => {
  const value = process.env[name];

  if (!value) throw new Error(`${name} is not defined in the .env file`);

  return value;
};

const address = required("ELECTION_CONTRACT");

const { abi } = JSON.parse(
  readFileSync(
    new URL(
      "../../chain-sol/artifacts/contracts/StudentElection.sol/StudentElection.json",
      import.meta.url
    ),
    "utf8"
  )
);

await mongoose.connect(required("MONGO_URI"));
await Promise.all([ChainEvent.init(), IndexedBlock.init()]);

const source = createEthersSource({
  rpcUrl: process.env.CHAIN_RPC_URL ?? "http://127.0.0.1:8545",
  address,
  abi
});

const store = createMongoStore({ contract: address });

if (process.argv.includes("--reset")) {
  await store.reset();
  console.log("[indexer] reset: everything copied so far was deleted");
}

const publisher = process.env.REDIS_URL ? createChangePublisher(process.env.REDIS_URL) : null;

const indexer = createIndexer({
  source,
  store,
  onChange: publisher ? (change) => publisher.publish(change) : null,
  startBlock: Number(process.env.INDEXER_START_BLOCK ?? 0),
  confirmations: Number(process.env.INDEXER_CONFIRMATIONS ?? 0)
});

const controller = new AbortController();

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => controller.abort());
}

try {
  console.log("[indexer] watching", address);

  await indexer.run({
    pollMs: Number(process.env.INDEXER_POLL_MS ?? 2000),
    signal: controller.signal
  });
} catch (error) {
  console.error("[indexer] stopped:", error.code ?? error.message);

  if (error.code === "REORG_TOO_DEEP") {
    console.error(
      "The chain no longer matches what was copied. Check the network, then run again with --reset."
    );
  }

  process.exitCode = 1;
} finally {
  source.close();
  await mongoose.disconnect();
}
