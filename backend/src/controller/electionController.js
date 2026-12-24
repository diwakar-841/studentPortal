import User from "../model/userModel.js";
import AppError from "../utils/AppError.js";
import { createChain } from "../election/chain.js";
import { createElectionService } from "../election/service.js";
import { createMongoStore } from "../election/mongoStore.js";
import { notifyUsers } from "../service/notificationService.js";

const asVoter = (user) => ({ id: String(user._id), name: user.name, email: user.email });

export const directory = {
  allVoters: async () =>
    (await User.find({ emailVerified: true, role: "user" }).select("name email").lean()).map(
      asVoter
    ),

  byEmails: async (emails) =>
    (
      await User.find({ email: { $in: emails }, emailVerified: true })
        .select("name email")
        .lean()
    ).map(asVoter)
};

let injected = null;
let pending = null;

export const useElectionService = (service) => {
  injected = service;
  pending = null;
};

const build = async () => {
  const { CHAIN_RPC_URL, ELECTION_CONTRACT, CHAIN_AUTHORITY_KEY, ELECTION_WALLET_SECRET } =
    process.env;

  if (!ELECTION_CONTRACT || !CHAIN_AUTHORITY_KEY || !ELECTION_WALLET_SECRET) {
    throw new AppError("Elections are not set up on this server", 503);
  }

  let chain;

  try {
    chain = await createChain({
      rpcUrl: CHAIN_RPC_URL ?? "http://127.0.0.1:8545",
      address: ELECTION_CONTRACT,
      authorityKey: CHAIN_AUTHORITY_KEY,
      walletSecret: ELECTION_WALLET_SECRET
    });
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND") {
      throw new AppError("Elections need the ethers package: run npm install ethers", 503);
    }

    throw error;
  }

  return createElectionService({
    chain,
    directory,
    store: createMongoStore(),
    notify: (userIds, { title, body, data }) =>
      notifyUsers(userIds, { type: "announcement", title, body, data })
  });
};

const service = () => {
  if (injected) return Promise.resolve(injected);

  pending ??= build().catch((error) => {
    pending = null;
    throw error;
  });

  return pending;
};

const currentUser = async (req) => {
  const user = await User.findById(req.user.userId).select("name email").lean();

  if (!user) throw new AppError("User not found", 404);

  return asVoter(user);
};

const handle = (action) => async (req, res, next) => {
  try {
    return await action(req, res, await service());
  } catch (error) {
    return next(error);
  }
};

export const listElections = handle(async (req, res, elections) =>
  res.status(200).json({ elections: await elections.list() })
);

export const getElection = handle(async (req, res, elections) =>
  res.status(200).json(await elections.get(req.params.id, req.user.userId))
);

export const createElection = handle(async (req, res, elections) => {
  const election = await elections.create(req.body);
  res.locals.electionId = election.id;

  return res.status(201).json({ election });
});

export const acceptNomination = handle(async (req, res, elections) =>
  res.status(201).json(await elections.accept(req.params.id, await currentUser(req)))
);

export const declineNomination = handle(async (req, res, elections) =>
  res.status(200).json(await elections.decline(req.params.id, await currentUser(req)))
);

export const declareResults = handle(async (req, res, elections) =>
  res.status(200).json(await elections.declare(req.params.id))
);

export const castVote = handle(async (req, res, elections) =>
  res
    .status(201)
    .json(await elections.vote(req.params.id, await currentUser(req), req.body?.candidate))
);
