import { createHash } from "node:crypto";

const revert = (name) => {
  const error = new Error(`execution reverted with custom error '${name}()'`);
  error.errorName = name;

  return error;
};

export const createFakeElectionChain = ({ start = 1_000_000 } = {}) => {
  let clock = start;
  const elections = new Map();
  const calls = { authorize: [] };

  const addressOf = (userId) =>
    `0x${createHash("sha256").update(String(userId)).digest("hex").slice(0, 40)}`;

  const find = (id) => {
    const election = elections.get(id);

    if (!election) throw revert("UnknownElection");

    return election;
  };

  return {
    calls,
    advance: (seconds) => {
      clock += seconds;
    },
    clock: () => clock,
    addressOf,
    now: async () => clock,

    listElectionIds: async () => [...elections.keys()],

    getElection: async (id) => {
      const e = find(id);

      return {
        title: e.title,
        candidacyStart: e.candidacyStart,
        candidacyEnd: e.candidacyEnd,
        votingStart: e.votingStart,
        votingEnd: e.votingEnd,
        eligibleCount: e.eligible.size,
        totalVotes: [...e.votes.values()].reduce((a, b) => a + b, 0),
        candidateCount: e.candidates.length
      };
    },

    getResults: async (id) => {
      const e = find(id);

      return e.candidates.map((address) => ({
        address,
        name: e.names.get(address),
        votes: e.votes.get(address) ?? 0
      }));
    },

    isEligible: async (id, voter) => find(id).eligible.has(voter),

    hasVoted: async (id, voter) => find(id).voted.has(voter),

    createElection: async (id, title, candidacyStart, candidacyEnd, votingStart, votingEnd) => {
      if (
        !(candidacyStart < candidacyEnd && candidacyEnd <= votingStart && votingStart < votingEnd)
      ) {
        throw revert("InvalidSchedule");
      }

      if (clock >= candidacyStart) throw revert("ElectionAlreadyStarted");
      if (elections.has(id)) throw revert("ElectionExists");

      elections.set(id, {
        title,
        candidacyStart,
        candidacyEnd,
        votingStart,
        votingEnd,
        eligible: new Set(),
        voted: new Set(),
        candidates: [],
        names: new Map(),
        votes: new Map()
      });
    },

    authorizeVoters: async (id, voters) => {
      const e = find(id);

      if (clock >= e.votingStart) throw revert("RollClosed");

      for (const voter of voters) {
        if (e.eligible.has(voter)) throw revert("AlreadyAuthorized");
        e.eligible.add(voter);
      }

      calls.authorize.push(voters.length);
    },

    registerCandidate: async (id, userId, name) => {
      const e = find(id);
      const address = addressOf(userId);

      if (clock < e.candidacyStart || clock >= e.candidacyEnd) throw revert("CandidacyClosed");
      if (!e.eligible.has(address)) throw revert("NotEligible");
      if (e.names.has(address)) throw revert("AlreadyCandidate");

      e.names.set(address, name);
      e.candidates.push(address);
    },

    castVote: async (id, userId, candidate) => {
      const e = find(id);
      const address = addressOf(userId);

      if (clock < e.votingStart) throw revert("VotingNotOpen");
      if (clock >= e.votingEnd) throw revert("VotingClosed");
      if (!e.eligible.has(address)) throw revert("NotEligible");
      if (e.voted.has(address)) throw revert("AlreadyVoted");
      if (!e.names.has(candidate)) throw revert("UnknownCandidate");

      e.voted.add(address);
      e.votes.set(candidate, (e.votes.get(candidate) ?? 0) + 1);
    }
  };
};
