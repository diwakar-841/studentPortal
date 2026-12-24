export const buildResults = (events) => {
  let title = null;
  let created = false;

  const eligible = new Set();
  const candidates = new Map();
  const choice = new Map();

  for (const { name, args } of events) {
    switch (name) {
      case "ElectionCreated":
        created = true;
        title = args.title;
        break;
      case "VoterAuthorized":
        eligible.add(args.voter);
        break;
      case "CandidateRegistered":
        candidates.set(args.candidate, args.name);
        break;
      case "VoteCast":
        choice.set(args.voter, args.candidate);
        break;
      default:
        break;
    }
  }

  if (!created) return null;

  const counts = new Map([...candidates.keys()].map((candidate) => [candidate, 0]));

  for (const candidate of choice.values()) {
    counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
  }

  const results = [...candidates.entries()]
    .map(([candidate, name]) => ({
      candidate,
      name,
      votes: counts.get(candidate)
    }))
    .sort((a, b) => b.votes - a.votes || a.candidate.localeCompare(b.candidate));

  const top = results.length > 0 ? results[0].votes : 0;
  const leaders = results.filter((result) => result.votes === top && top > 0);

  return {
    title,
    eligible: eligible.size,
    totalVotes: choice.size,
    turnout: eligible.size === 0 ? 0 : choice.size / eligible.size,
    results,
    leaders,
    tied: leaders.length > 1
  };
};
