import { ballotTokenMessage, isValidTokenKey, verifySignature } from "./blind.js";
import { canonical, sha256 } from "./hash.js";

const HEX_64 = /^[0-9a-f]{64}$/;
const HEX_TOKEN = /^[0-9a-f]{512}$/;
const ELECTION_ID = /^[a-z0-9-]{3,40}$/;

export const MAX_VOTERS_PER_TRANSACTION = 200;

export class ElectionError extends Error {
  constructor(code) {
    super(code);
    this.name = "ElectionError";
    this.code = code;
  }
}

const fail = (code) => {
  throw new ElectionError(code);
};

export const commitVote = ({ electionId, candidate, salt }) =>
  sha256(canonical({ domain: "ballot-commit:v1", electionId, candidate, salt }));

const exactKeys = (data, keys) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("INVALID_DATA");

  const actual = Object.keys(data).sort();
  const expected = [...keys].sort();

  if (actual.length !== expected.length || actual.some((key, i) => key !== expected[i])) {
    fail("INVALID_DATA");
  }
};

const isTime = (value) => Number.isSafeInteger(value) && value >= 0;
const isText = (value, max) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

const getElection = (state, electionId) => {
  if (typeof electionId !== "string" || !Object.hasOwn(state.elections, electionId)) {
    fail("UNKNOWN_ELECTION");
  }

  return state.elections[electionId];
};

const requireKind = (election, kind) => {
  if (election.kind !== kind) fail("WRONG_ELECTION_TYPE");
};

const requireAuthority = (authorities, tx) => {
  if (!authorities.includes(tx.from)) fail("NOT_AUTHORIZED");
};

const readVoterList = (voters) => {
  if (!Array.isArray(voters) || voters.length === 0 || voters.length > MAX_VOTERS_PER_TRANSACTION) {
    fail("INVALID_DATA");
  }

  if (!voters.every((voter) => typeof voter === "string" && HEX_64.test(voter)))
    fail("INVALID_DATA");
  if (new Set(voters).size !== voters.length) fail("INVALID_DATA");

  return voters;
};

const BASE_KEYS = [
  "electionId",
  "title",
  "candidacyStart",
  "candidacyEnd",
  "votingStart",
  "votingEnd"
];

const createElection = (state, tx, blockTime, authorities, kind) => {
  requireAuthority(authorities, tx);

  const { data } = tx;
  const isPrivate = kind === "private";

  exactKeys(data, isPrivate ? [...BASE_KEYS, "revealEnd", "tokenKey"] : BASE_KEYS);

  if (typeof data.electionId !== "string" || !ELECTION_ID.test(data.electionId))
    fail("INVALID_DATA");
  if (!isText(data.title, 100)) fail("INVALID_DATA");

  const times = [data.candidacyStart, data.candidacyEnd, data.votingStart, data.votingEnd];
  if (isPrivate) times.push(data.revealEnd);
  if (!times.every(isTime)) fail("INVALID_DATA");

  if (isPrivate && !isValidTokenKey(data.tokenKey)) fail("INVALID_DATA");
  const ordered =
    data.candidacyStart < data.candidacyEnd &&
    data.candidacyEnd <= data.votingStart &&
    data.votingStart < data.votingEnd &&
    (!isPrivate || data.votingEnd < data.revealEnd);

  if (!ordered) fail("INVALID_SCHEDULE");

  if (blockTime >= data.candidacyStart) fail("ELECTION_ALREADY_STARTED");
  if (Object.hasOwn(state.elections, data.electionId)) fail("ELECTION_EXISTS");

  const election = {
    kind,
    title: data.title,
    candidacyStart: data.candidacyStart,
    candidacyEnd: data.candidacyEnd,
    votingStart: data.votingStart,
    votingEnd: data.votingEnd,
    voters: {},
    candidates: {}
  };

  if (isPrivate) {
    election.revealEnd = data.revealEnd;
    election.tokenKey = { n: data.tokenKey.n, e: data.tokenKey.e };
    election.issued = {};
    election.commits = {};
    election.reveals = {};
  } else {
    election.votes = {};
  }

  state.elections[data.electionId] = election;
};

const authorizeVoters = (state, tx, blockTime, authorities) => {
  requireAuthority(authorities, tx);

  exactKeys(tx.data, ["electionId", "voters"]);

  const election = getElection(state, tx.data.electionId);
  const voters = readVoterList(tx.data.voters);

  if (blockTime >= election.votingStart) fail("ROLL_CLOSED");

  if (voters.some((voter) => Object.hasOwn(election.voters, voter))) fail("ALREADY_AUTHORIZED");

  for (const voter of voters) election.voters[voter] = true;
};

const registerCandidate = (state, tx, blockTime) => {
  exactKeys(tx.data, ["electionId", "name"]);

  const election = getElection(state, tx.data.electionId);

  if (!isText(tx.data.name, 60)) fail("INVALID_DATA");
  if (blockTime < election.candidacyStart || blockTime >= election.candidacyEnd)
    fail("CANDIDACY_CLOSED");
  if (!Object.hasOwn(election.voters, tx.from)) fail("NOT_ELIGIBLE");
  if (Object.hasOwn(election.candidates, tx.from)) fail("ALREADY_CANDIDATE");

  election.candidates[tx.from] = { name: tx.data.name.trim() };
};

const castVote = (state, tx, blockTime) => {
  exactKeys(tx.data, ["electionId", "candidate"]);

  const election = getElection(state, tx.data.electionId);
  requireKind(election, "open");

  if (typeof tx.data.candidate !== "string" || !HEX_64.test(tx.data.candidate))
    fail("INVALID_DATA");
  if (blockTime < election.votingStart) fail("VOTING_NOT_OPEN");
  if (blockTime >= election.votingEnd) fail("VOTING_CLOSED");
  if (!Object.hasOwn(election.voters, tx.from)) fail("NOT_ELIGIBLE");
  if (Object.hasOwn(election.votes, tx.from)) fail("ALREADY_VOTED");
  if (!Object.hasOwn(election.candidates, tx.data.candidate)) fail("UNKNOWN_CANDIDATE");

  election.votes[tx.from] = tx.data.candidate;
};

const issueTokens = (state, tx, blockTime, authorities) => {
  requireAuthority(authorities, tx);

  exactKeys(tx.data, ["electionId", "voters"]);

  const election = getElection(state, tx.data.electionId);
  requireKind(election, "private");

  const voters = readVoterList(tx.data.voters);

  if (blockTime >= election.votingEnd) fail("TOKEN_WINDOW_CLOSED");
  if (!voters.every((voter) => Object.hasOwn(election.voters, voter))) fail("NOT_ELIGIBLE");
  if (voters.some((voter) => Object.hasOwn(election.issued, voter))) fail("ALREADY_ISSUED");

  for (const voter of voters) election.issued[voter] = true;
};

const commitBallot = (state, tx, blockTime) => {
  exactKeys(tx.data, ["electionId", "commitment", "token"]);

  const election = getElection(state, tx.data.electionId);
  requireKind(election, "private");

  const { commitment, token } = tx.data;

  if (typeof commitment !== "string" || !HEX_64.test(commitment)) fail("INVALID_DATA");
  if (typeof token !== "string" || !HEX_TOKEN.test(token)) fail("INVALID_DATA");

  if (blockTime < election.votingStart) fail("VOTING_NOT_OPEN");
  if (blockTime >= election.votingEnd) fail("VOTING_CLOSED");

  if (Object.hasOwn(election.voters, tx.from)) fail("BALLOT_KEY_ON_ROLL");
  if (Object.hasOwn(election.commits, tx.from)) fail("ALREADY_COMMITTED");

  if (!verifySignature(election.tokenKey, ballotTokenMessage(tx.data.electionId, tx.from), token)) {
    fail("INVALID_TOKEN");
  }

  if (Object.keys(election.commits).length >= Object.keys(election.issued).length)
    fail("TOKEN_CAP_EXCEEDED");

  election.commits[tx.from] = commitment;
};

const revealBallot = (state, tx, blockTime) => {
  exactKeys(tx.data, ["electionId", "candidate", "salt"]);

  const election = getElection(state, tx.data.electionId);
  requireKind(election, "private");

  const { candidate, salt } = tx.data;

  if (typeof candidate !== "string" || !HEX_64.test(candidate)) fail("INVALID_DATA");
  if (typeof salt !== "string" || !HEX_64.test(salt)) fail("INVALID_DATA");

  if (blockTime < election.votingEnd) fail("REVEAL_NOT_OPEN");
  if (blockTime >= election.revealEnd) fail("REVEAL_CLOSED");

  if (!Object.hasOwn(election.commits, tx.from)) fail("NO_COMMITMENT");
  if (Object.hasOwn(election.reveals, tx.from)) fail("ALREADY_REVEALED");

  if (
    commitVote({ electionId: tx.data.electionId, candidate, salt }) !== election.commits[tx.from]
  ) {
    fail("COMMITMENT_MISMATCH");
  }

  if (!Object.hasOwn(election.candidates, candidate)) fail("UNKNOWN_CANDIDATE");

  election.reveals[tx.from] = candidate;
};

export const createElectionRules = ({ authorities }) => {
  if (
    !Array.isArray(authorities) ||
    authorities.length === 0 ||
    !authorities.every((key) => HEX_64.test(key))
  ) {
    throw new Error("authorities must be a non-empty list of public keys");
  }

  return {
    initialState: () => ({ elections: {} }),

    apply(state, tx, { blockTime }) {
      switch (tx.type) {
        case "election:create":
          return createElection(state, tx, blockTime, authorities, "open");
        case "election:create-private":
          return createElection(state, tx, blockTime, authorities, "private");
        case "voters:authorize":
          return authorizeVoters(state, tx, blockTime, authorities);
        case "candidate:register":
          return registerCandidate(state, tx, blockTime);
        case "vote:cast":
          return castVote(state, tx, blockTime);
        case "tokens:issue":
          return issueTokens(state, tx, blockTime, authorities);
        case "ballot:commit":
          return commitBallot(state, tx, blockTime);
        case "ballot:reveal":
          return revealBallot(state, tx, blockTime);
        default:
          return fail("UNKNOWN_TRANSACTION_TYPE");
      }
    }
  };
};

export const tally = (state, electionId, now) => {
  const election = getElection(state, electionId);
  const isPrivate = election.kind === "private";

  const cast = isPrivate ? election.reveals : election.votes;
  const counts = Object.fromEntries(Object.keys(election.candidates).map((id) => [id, 0]));

  for (const candidate of Object.values(cast)) counts[candidate] += 1;

  const results = Object.entries(election.candidates)
    .map(([candidate, { name }]) => ({ candidate, name, votes: counts[candidate] }))
    .sort((a, b) => b.votes - a.votes || a.candidate.localeCompare(b.candidate));

  const totalVotes = Object.keys(cast).length;
  const eligible = Object.keys(election.voters).length;
  const finished = now >= (isPrivate ? election.revealEnd : election.votingEnd);

  const top = results.length > 0 ? results[0].votes : 0;
  const leaders = results.filter((result) => result.votes === top);

  const summary = {
    title: election.title,
    finished,
    eligible,
    totalVotes,
    turnout: eligible === 0 ? 0 : totalVotes / eligible,
    results,
    winner: finished && top > 0 && leaders.length === 1 ? leaders[0] : null,
    tied: finished && top > 0 && leaders.length > 1
  };

  if (!isPrivate) return summary;

  const committed = Object.keys(election.commits).length;

  return {
    ...summary,
    tokensIssued: Object.keys(election.issued).length,
    committed,
    unrevealed: committed - totalVotes
  };
};
