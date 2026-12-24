import "dotenv/config";
import { readFileSync } from "node:fs";
import { ContractFactory, JsonRpcProvider, Wallet } from "ethers";

const artifact = JSON.parse(
  readFileSync(
    new URL(
      "../chain-sol/artifacts/contracts/StudentElection.sol/StudentElection.json",
      import.meta.url
    ),
    "utf8"
  )
);

const rpcUrl = process.env.CHAIN_RPC_URL || "http://127.0.0.1:8545";
const key = process.env.CHAIN_AUTHORITY_KEY;

if (!key) {
  console.error("CHAIN_AUTHORITY_KEY is not set in backend/.env");
  process.exit(1);
}

const wallet = new Wallet(key, new JsonRpcProvider(rpcUrl));
const factory = new ContractFactory(artifact.abi, artifact.bytecode, wallet);
const contract = await factory.deploy([wallet.address]);

await contract.waitForDeployment();

console.log("Deployed StudentElection");
console.log(`ELECTION_CONTRACT=${await contract.getAddress()}`);
console.log(`Authority account: ${wallet.address}`);
