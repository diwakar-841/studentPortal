const ELECTION_ID = /^0x[0-9a-f]{64}$/;

export const normalizeId = (text) =>
  String(text ?? "")
    .trim()
    .toLowerCase();

export const isElectionId = (text) => ELECTION_ID.test(normalizeId(text));

export const shortAddress = (address) =>
  typeof address === "string" && address.length > 12
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : String(address ?? "");

export const formatPercent = (part, whole) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%";

export const describeLead = (data) => {
  if (!data) return "";
  if (data.totalVotes === 0) return "No votes have been counted yet.";

  const names = data.leaders.map((leader) => leader.name);

  if (data.tied) return `Tied for the lead: ${names.join(", ")}.`;

  const [leader] = data.leaders;
  const word = leader.votes === 1 ? "vote" : "votes";

  return `${leader.name} leads with ${leader.votes} ${word}.`;
};

export const describeTurnout = (data) => {
  if (!data) return "";

  return `${data.totalVotes} of ${data.eligible} eligible voters have voted (${formatPercent(
    data.totalVotes,
    data.eligible
  )}).`;
};

const ERRORS = {
  INVALID_ELECTION_ID: "That is not a valid election id. It is 0x followed by 64 characters.",
  TOO_MANY_SUBSCRIPTIONS: "You are watching too many elections at once. Close one first.",
  TIMEOUT: "The server did not answer in time.",
  NO_ACK: "The server did not answer.",
  SERVER_ERROR: "The server could not load these results."
};

export const describeError = (code) => ERRORS[code] ?? "Something went wrong.";
