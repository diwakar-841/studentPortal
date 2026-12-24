import { readFileSync } from "node:fs";
import { Contract, JsonRpcProvider, id } from "ethers";

const [address, electionName = "leader-2026"] = process.argv.slice(2);

if (!address) {
  console.error("usage: node scripts/read.mjs <contractAddress> [electionName]");
  process.exit(1);
}

const artifact = JSON.parse(
  readFileSync(
    new URL("../artifacts/contracts/StudentElection.sol/StudentElection.json", import.meta.url),
    "utf8"
  )
);

const provider = new JsonRpcProvider(process.env.RPC_URL ?? "http://127.0.0.1:8545");
const election = new Contract(address, artifact.abi, provider);
const electionId = id(electionName);

const info = await election.getElection(electionId);
console.log(
  info.title,
  "| eligible:",
  info.eligibleCount.toString(),
  "| votes:",
  info.totalVotes.toString()
);

const [candidates, names, counts] = await election.getResults(electionId);
candidates.forEach((candidate, i) => console.log(" ", names[i], candidate, counts[i].toString()));

for (const log of await election.queryFilter(election.filters.VoteCast(electionId))) {
  console.log("  block", log.blockNumber, log.args.voter, "->", log.args.candidate);
}

provider.destroy();
