import AppError from "../utils/AppError.js";

const CONTRACT_ERRORS = {
  NotAuthority: [403, "The server's election account is not allowed to do this"],
  UnknownElection: [404, "Election not found"],
  ElectionExists: [409, "An election with this id already exists"],
  InvalidSchedule: [400, "The times must run in order"],
  ElectionAlreadyStarted: [400, "Candidacy must open in the future"],
  RollClosed: [409, "The voter list is closed once voting has started"],
  AlreadyAuthorized: [409, "This voter is already on the list"],
  CandidacyClosed: [409, "Candidacy is not open right now"],
  NotEligible: [403, "You are not on the voter list of this election"],
  AlreadyCandidate: [409, "You are already a candidate"],
  VotingNotOpen: [409, "Voting is not open yet"],
  VotingClosed: [409, "Voting has closed"],
  AlreadyVoted: [409, "You have already voted in this election"],
  UnknownCandidate: [400, "That person is not a candidate in this election"],
  InvalidData: [400, "The election data is not valid"]
};

const NETWORK_HINTS = ["ECONNREFUSED", "could not detect network", "fetch failed", "ENOTFOUND"];

export const contractErrorName = (error) => {
  const direct = error?.revert?.name ?? error?.errorName;

  if (direct && CONTRACT_ERRORS[direct]) return direct;

  const text = `${error?.shortMessage ?? ""} ${error?.message ?? ""}`;

  return Object.keys(CONTRACT_ERRORS).find((name) => text.includes(name)) ?? null;
};

export const toAppError = (error) => {
  if (error instanceof AppError) return error;

  const name = contractErrorName(error);

  if (name) return new AppError(CONTRACT_ERRORS[name][1], CONTRACT_ERRORS[name][0]);

  const text = `${error?.code ?? ""} ${error?.shortMessage ?? ""} ${error?.message ?? ""}`;

  if (error?.code === "CALL_EXCEPTION") {
    return new AppError(
      "The blockchain rejected this action. Check the election times and that your account has a name.",
      409
    );
  }

  if (error?.code === "INSUFFICIENT_FUNDS") {
    return new AppError("The election account has no funds for gas", 503);
  }

  if (NETWORK_HINTS.some((hint) => text.includes(hint)) || error?.code === "NETWORK_ERROR") {
    return new AppError("The blockchain node is not reachable. Start it and try again.", 503);
  }

  return error;
};
