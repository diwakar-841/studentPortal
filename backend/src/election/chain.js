import { readFileSync } from "node:fs";
import AppError from "../utils/AppError.js";
import { privateKeyForUser } from "./wallets.js";

const ABI_URL = new URL(
  "../../chain-sol/artifacts/contracts/StudentElection.sol/StudentElection.json",
  import.meta.url
);

export const loadAbi = () => JSON.parse(readFileSync(ABI_URL, "utf8")).abi;

export const createChain = async ({
  rpcUrl,
  address,
  authorityKey,
  walletSecret,
  fundingEth = "0.05",
  abi = loadAbi()
}) => {
  const { Contract, Interface, JsonRpcProvider, Wallet, parseEther } = await import("ethers");

  const provider = new JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
  const iface = new Interface(abi);

  if ((await provider.getCode(address)) === "0x") {
    throw new AppError(
      "No election contract at ELECTION_CONTRACT. If the chain was restarted, deploy again and update .env",
      503
    );
  }

  const authority = new Wallet(authorityKey, provider);
  const reader = new Contract(address, abi, provider);
  const asAuthority = new Contract(address, abi, authority);
  const wallets = new Map();

  const walletOf = (userId) => {
    const key = String(userId);

    if (!wallets.has(key)) {
      wallets.set(key, new Wallet(privateKeyForUser(walletSecret, key), provider));
    }

    return wallets.get(key);
  };

  let tail = Promise.resolve();

  const serial = (task) => {
    const run = tail.then(task);
    tail = run.catch(() => {});

    return run;
  };

  const decoded = async (task) => {
    try {
      return await task();
    } catch (error) {
      if (!error.errorName && typeof error.data === "string") {
        try {
          error.errorName = iface.parseError(error.data)?.name;
        } catch {
          error.errorName = undefined;
        }
      }

      throw error;
    }
  };

  const send = (task) => serial(() => decoded(async () => (await task()).wait()));

  const fund = async (addresses) => {
    const minimum = parseEther("0.01");

    for (const to of addresses) {
      if ((await provider.getBalance(to)) < minimum) {
        await (await authority.sendTransaction({ to, value: parseEther(fundingEth) })).wait();
      }
    }
  };

  return {
    authorityAddress: authority.address,

    now: async () =>
      Math.max((await provider.getBlock("latest")).timestamp, Math.floor(Date.now() / 1000)),

    addressOf: (userId) => walletOf(userId).address,

    listElectionIds: async () => {
      const logs = await reader.queryFilter(reader.filters.ElectionCreated(), 0);

      return logs.map((log) => String(log.args.id));
    },

    getElection: (id) =>
      decoded(async () => {
        const v = await reader.getElection(id);

        return {
          title: v.title,
          candidacyStart: Number(v.candidacyStart),
          candidacyEnd: Number(v.candidacyEnd),
          votingStart: Number(v.votingStart),
          votingEnd: Number(v.votingEnd),
          eligibleCount: Number(v.eligibleCount),
          totalVotes: Number(v.totalVotes),
          candidateCount: Number(v.candidateCount)
        };
      }),

    getResults: (id) =>
      decoded(async () => {
        const [candidates, names, counts] = await reader.getResults(id);

        return candidates.map((candidate, i) => ({
          address: String(candidate),
          name: names[i],
          votes: Number(counts[i])
        }));
      }),

    isEligible: (id, voter) => decoded(() => reader.isEligible(id, voter)),

    hasVoted: (id, voter) => decoded(() => reader.hasVoted(id, voter)),

    createElection: (id, title, candidacyStart, candidacyEnd, votingStart, votingEnd) =>
      send(() =>
        asAuthority.createElection(id, title, candidacyStart, candidacyEnd, votingStart, votingEnd)
      ),

    authorizeVoters: (id, voters) =>
      serial(() =>
        decoded(async () => {
          await fund(voters);
          await (await asAuthority.authorizeVoters(id, voters)).wait();
        })
      ),

    registerCandidate: (id, userId, name) =>
      send(() => new Contract(address, abi, walletOf(userId)).registerCandidate(id, name)),

    castVote: (id, userId, candidate) =>
      send(() => new Contract(address, abi, walletOf(userId)).castVote(id, candidate))
  };
};
