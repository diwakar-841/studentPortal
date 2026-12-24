import AppError from "../utils/AppError.js";

export const PHASES = Object.freeze({
  UPCOMING: "upcoming",
  CANDIDACY: "candidacy",
  WAITING: "waiting",
  VOTING: "voting",
  CLOSED: "closed"
});

export const phaseOf = (schedule, now) => {
  if (now < schedule.candidacyStart) return PHASES.UPCOMING;
  if (now < schedule.candidacyEnd) return PHASES.CANDIDACY;
  if (now < schedule.votingStart) return PHASES.WAITING;
  if (now < schedule.votingEnd) return PHASES.VOTING;

  return PHASES.CLOSED;
};

export const MIN_WINDOW_SECONDS = 15 * 60;
export const MAX_WINDOW_SECONDS = 7 * 24 * 60 * 60;

const MAX_TITLE_BYTES = 100;
const FIELDS = ["candidacyStart", "candidacyEnd", "votingStart", "votingEnd"];

const toSeconds = (value, field) => {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;

  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new AppError(`${field} must be a time in whole seconds`, 400);
  }

  return number;
};

export const validateElectionInput = (input, now) => {
  const title = typeof input?.title === "string" ? input.title.trim() : "";

  if (!title) throw new AppError("title is required", 400);

  if (Buffer.byteLength(title) > MAX_TITLE_BYTES) {
    throw new AppError(`title can be at most ${MAX_TITLE_BYTES} bytes`, 400);
  }

  const schedule = Object.fromEntries(
    FIELDS.map((field) => [field, toSeconds(input[field], field)])
  );

  if (
    !(
      schedule.candidacyStart < schedule.candidacyEnd &&
      schedule.candidacyEnd <= schedule.votingStart &&
      schedule.votingStart < schedule.votingEnd
    )
  ) {
    throw new AppError(
      "The times must run in order: candidacy opens, candidacy closes, voting opens, voting closes",
      400
    );
  }

  if (schedule.candidacyEnd - schedule.candidacyStart < MIN_WINDOW_SECONDS) {
    throw new AppError("Registration must stay open for at least 15 minutes", 400);
  }

  if (schedule.votingEnd - schedule.votingStart < MIN_WINDOW_SECONDS) {
    throw new AppError("Voting must stay open for at least 15 minutes", 400);
  }

  if (schedule.candidacyEnd - schedule.candidacyStart > MAX_WINDOW_SECONDS) {
    throw new AppError("Registration can stay open for at most 7 days", 400);
  }

  if (schedule.votingEnd - schedule.votingStart > MAX_WINDOW_SECONDS) {
    throw new AppError("Voting can stay open for at most 7 days", 400);
  }

  if (schedule.candidacyStart <= now) {
    throw new AppError("Candidacy must open in the future", 400);
  }

  return { title, ...schedule };
};
