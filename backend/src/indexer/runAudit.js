import "dotenv/config";
import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import { createEthersSource } from "./ethersSource.js";
import { createMongoStore } from "./mongoStore.js";
import { auditIndex } from "./audit.js";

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

const source = createEthersSource({
  rpcUrl: process.env.CHAIN_RPC_URL ?? "http://127.0.0.1:8545",
  address,
  abi
});

try {
  const report = await auditIndex({
    source,
    store: createMongoStore({ contract: address }),
    startBlock: Number(process.env.INDEXER_START_BLOCK ?? 0)
  });

  console.log(JSON.stringify(report, null, 2));

  process.exitCode =
    report.status === "MISMATCH" ? 1 : report.status === "REORG_IN_PROGRESS" ? 2 : 0;
} finally {
  source.close();
  await mongoose.disconnect();
}
