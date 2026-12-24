import AppError from "../utils/AppError.js";
import { PHASES } from "./phase.js";

export const START_RULES = Object.freeze({ AT_LEAST_TWO: "atLeastTwo", ALL_ACCEPT: "allAccept" });
export const RESULTS_MODES = Object.freeze({ LIVE: "live", MANUAL: "manual" });
export const OUTCOMES = Object.freeze({
  PENDING: "pending",
  GOING: "going",
  CANCELLED: "cancelled"
});
export const MAX_NOMINEES = 50;

export const LEGACY_META = Object.freeze({
  startRule: START_RULES.AT_LEAST_TWO,
  resultsMode: RESULTS_MODES.LIVE,
  declared: false,
  nominees: [],
  legacy: true
});

export const validateOptions = (input) => {
  const startRule = input?.startRule ?? START_RULES.AT_LEAST_TWO;
  const resultsMode = input?.resultsMode ?? RESULTS_MODES.LIVE;

  if (!Object.values(START_RULES).includes(startRule)) {
    throw new AppError("startRule must be atLeastTwo or allAccept", 400);
  }

  if (!Object.values(RESULTS_MODES).includes(resultsMode)) {
    throw new AppError("resultsMode must be live or manual", 400);
  }

  return { startRule, resultsMode };
};

const count = (meta, status) => meta.nominees.filter((n) => n.status === status).length;

export const outcomeOf = (meta, phase) => {
  if (meta.legacy) return OUTCOMES.GOING;

  const registrationOver = phase !== PHASES.UPCOMING && phase !== PHASES.CANDIDACY;
  const accepted = count(meta, "accepted");
  const declined = count(meta, "declined");
  const pending = count(meta, "pending");

  if (meta.startRule === START_RULES.ALL_ACCEPT) {
    if (declined > 0) return OUTCOMES.CANCELLED;
    if (!registrationOver) return OUTCOMES.PENDING;

    return pending > 0 ? OUTCOMES.CANCELLED : OUTCOMES.GOING;
  }

  if (accepted + pending < 2) return OUTCOMES.CANCELLED;
  if (!registrationOver) return OUTCOMES.PENDING;

  return accepted >= 2 ? OUTCOMES.GOING : OUTCOMES.CANCELLED;
};

export const resultsVisible = (meta, phase, outcome) => {
  if (outcome === OUTCOMES.CANCELLED) return false;
  if (meta.resultsMode === RESULTS_MODES.MANUAL) return meta.declared;

  return phase === PHASES.VOTING || phase === PHASES.CLOSED;
};

export const canDeclare = (meta, phase, outcome) =>
  meta.resultsMode === RESULTS_MODES.MANUAL &&
  phase === PHASES.CLOSED &&
  outcome === OUTCOMES.GOING &&
  !meta.declared;
