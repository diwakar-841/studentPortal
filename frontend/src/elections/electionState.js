export const MIN_WINDOW_SECONDS = 15 * 60;
export const MAX_WINDOW_SECONDS = 7 * 24 * 60 * 60;

export const PHASE_LABELS = {
  upcoming: "Starting soon",
  candidacy: "Candidate requests open",
  waiting: "Waiting for voting",
  voting: "Voting open",
  closed: "Closed"
};

export const PHASE_TONES = {
  upcoming: "",
  candidacy: "warn",
  waiting: "",
  voting: "good",
  closed: "bad"
};

export const PHASE_HELP = {
  upcoming: "Nominated students will be asked to stand as candidates soon.",
  candidacy: "Nominated students can accept or decline now.",
  waiting: "Requests are closed. Voting opens soon.",
  voting: "Eligible voters can cast one vote.",
  closed: "Voting is over."
};

export const START_RULES = [
  { value: "atLeastTwo", label: "Start if at least two candidates accept" },
  { value: "allAccept", label: "Cancel if even one nominee does not accept" }
];

export const RESULTS_MODES = [
  { value: "live", label: "Show live results while voting" },
  { value: "manual", label: "Keep results hidden until I declare them" }
];

export const statusOf = (election) => {
  if (election.outcome === "cancelled") return { label: "Cancelled", tone: "bad" };

  if (election.phase === "closed" && election.resultsMode === "manual" && !election.declared) {
    return { label: "Closed, results not declared", tone: "warn" };
  }

  return { label: PHASE_LABELS[election.phase], tone: PHASE_TONES[election.phase] };
};

export const helpOf = (election) => {
  if (election.outcome === "cancelled") {
    return "Not enough nominees accepted, so this election will not run.";
  }

  return PHASE_HELP[election.phase];
};

export const formatWhen = (seconds) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });

export const toLocalInput = (seconds) => {
  const date = new Date(seconds * 1000);
  const pad = (n) => String(n).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
};

export const toUnix = (text) => {
  const ms = new Date(text).getTime();

  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
};

export const demoSchedule = (nowSeconds) => ({
  candidacyStart: toLocalInput(nowSeconds + 60),
  candidacyEnd: toLocalInput(nowSeconds + 60 + MIN_WINDOW_SECONDS),
  votingStart: toLocalInput(nowSeconds + 60 + MIN_WINDOW_SECONDS),
  votingEnd: toLocalInput(nowSeconds + 60 + 2 * MIN_WINDOW_SECONDS)
});

export const checkElectionForm = (values, nowSeconds) => {
  const problems = {};
  const title = values.title.trim();

  if (!title) problems.title = "Title is required";
  else if (title.length > 100) problems.title = "Title can be at most 100 characters";

  const nominees = parseEmails(values.nominees);

  if (nominees.length < 2) problems.nominees = "Nominate at least two students by email";
  else if (nominees.length > 50) problems.nominees = "Nominate at most 50 students";

  const times = {};
  for (const key of ["candidacyStart", "candidacyEnd", "votingStart", "votingEnd"]) {
    times[key] = toUnix(values[key]);
    if (times[key] === null) problems[key] = "Pick a date and time";
  }

  if (Object.values(times).includes(null)) return { problems, body: null };

  if (times.candidacyStart <= nowSeconds)
    problems.candidacyStart = "Requests must start in the future";
  if (times.candidacyEnd - times.candidacyStart < MIN_WINDOW_SECONDS)
    problems.candidacyEnd = "Requests must stay open at least 15 minutes";
  if (times.candidacyEnd - times.candidacyStart > MAX_WINDOW_SECONDS)
    problems.candidacyEnd = "Requests can stay open at most 7 days";
  if (times.votingStart < times.candidacyEnd)
    problems.votingStart = "Voting cannot start before requests close";
  if (times.votingEnd - times.votingStart < MIN_WINDOW_SECONDS)
    problems.votingEnd = "Voting must stay open at least 15 minutes";
  if (times.votingEnd - times.votingStart > MAX_WINDOW_SECONDS)
    problems.votingEnd = "Voting can stay open at most 7 days";

  return Object.keys(problems).length > 0
    ? { problems, body: null }
    : {
        problems,
        body: {
          title,
          ...times,
          nominees,
          startRule: values.startRule,
          resultsMode: values.resultsMode
        }
      };
};

export const parseEmails = (text) => [
  ...new Set(
    String(text ?? "")
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  )
];

export const sharePercent = (votes, total) => (total > 0 ? Math.round((votes / total) * 100) : 0);

const spanOf = (seconds) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;

  const days = Math.floor(hours / 24);
  const extra = hours % 24;
  return extra ? `${days} d ${extra} h` : `${days} d`;
};

export const countdownOf = (election, nowSeconds) => {
  if (election.outcome === "cancelled") return "";

  const next = {
    upcoming: ["Candidate requests open in", election.candidacyStart],
    candidacy: ["Candidate requests close in", election.candidacyEnd],
    waiting: ["Voting opens in", election.votingStart],
    voting: ["Voting closes in", election.votingEnd]
  }[election.phase];

  if (!next) return "";

  return `${next[0]} ${spanOf(Math.max(0, next[1] - nowSeconds))}`;
};
