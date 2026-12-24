import "dotenv/config";
import { createChain } from "../src/election/chain.js";
import { createElectionService } from "../src/election/service.js";
import { phaseOf } from "../src/election/phase.js";
import { createFakeElectionStore } from "../tests/helpers/fakeElectionStore.js";

const rpcUrl = process.env.CHAIN_RPC_URL ?? "http://127.0.0.1:8545";

const required = (name) => {
  if (!process.env[name]) {
    console.error(`${name} is not set in backend/.env`);
    process.exit(1);
  }

  return process.env[name];
};

const rpc = async (method, params = []) => {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  const body = await res.json();

  if (body.error) throw new Error(`${method}: ${body.error.message}`);

  return body.result;
};

const travel = async (seconds) => {
  await rpc("evm_increaseTime", [seconds]);
  await rpc("evm_mine");
};

const people = ["alice", "bob", "carol"].map((name) => ({
  id: `smoke-${name}-${Date.now()}`,
  name,
  email: `${name}@smoke.test`
}));

const directory = {
  allVoters: async () => people,
  byEmails: async (emails) => people.filter((p) => emails.includes(p.email))
};

const chain = await createChain({
  rpcUrl,
  address: required("ELECTION_CONTRACT"),
  authorityKey: required("CHAIN_AUTHORITY_KEY"),
  walletSecret: required("ELECTION_WALLET_SECRET")
});

const service = createElectionService({ chain, directory, store: createFakeElectionStore() });
const step = (text) => console.log(`\n== ${text}`);
const check = (condition, text) => {
  console.log(`${condition ? "ok  " : "FAIL"} ${text}`);

  if (!condition) process.exitCode = 1;
};

step("create an election");
const now = await chain.now();
const { id } = await service.create({
  title: `Smoke test ${new Date().toISOString()}`,
  candidacyStart: now + 60,
  candidacyEnd: now + 60 + 900,
  votingStart: now + 60 + 900,
  votingEnd: now + 60 + 1800,
  nominees: [people[0].email, people[1].email],
  resultsMode: "manual"
});
console.log("id", id);

step("open requests and let both nominees accept");
await travel(70);
await service.accept(id, people[0]);
await service.accept(id, people[1]);
const afterCandidacy = await service.get(id, people[2].id);
check(afterCandidacy.results.length === 2, "two candidates are listed");
check(afterCandidacy.me.eligible === true, "carol is on the voter list");

step("open voting and vote");
await travel(900);
const [alice, bob] = (await service.get(id, people[2].id)).results;
await service.vote(id, people[0], bob.address);
await service.vote(id, people[1], bob.address);
await service.vote(id, people[2], alice.address);

try {
  await service.vote(id, people[2], alice.address);
  check(false, "a second vote is refused");
} catch (error) {
  check(error.statusCode === 409, `a second vote is refused (${error.message})`);
}

step("close, declare and read the result");
await travel(900);
await service.declare(id);
const final = await service.get(id, people[2].id);
check(phaseOf(final.election, final.serverTime) === "closed", "election is closed");
check(final.leaders.length === 1 && final.leaders[0].name === "bob", "bob wins with 2 votes");
console.table(final.results.map((r) => ({ name: r.name, votes: r.votes })));
