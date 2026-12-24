export const ACTIONS = [
  "election.created",
  "election.voters_added",
  "election.candidacy",
  "election.voted",
  "election.declined",
  "election.declared",
  "auth.login",
  "auth.logout",
  "auth.password_changed",
  "mfa.enabled",
  "mfa.disabled",
  "mfa.recovery_used",
  "mfa.codes_regenerated",
  "mfa.locked",
  "passkey.added",
  "passkey.removed",
  "passkey.login",
  "passkey.counter_replay",
  "user.role_changed",
  "student.created",
  "student.updated",
  "student.deleted",
  "student.restored",
  "retention.purged",
  "audit.read",
  "audit.verified"
];

export const OUTCOMES = ["success", "failure", "denied"];

const shortId = (id) => (typeof id === "string" && id.length > 8 ? `${id.slice(0, 8)}…` : id);

export const formatActor = (actor) =>
  actor?.id ? `${actor.role ?? "user"} ${shortId(actor.id)}` : "system";

export const formatTarget = (target) =>
  target?.type ? `${target.type}${target.id ? ` ${shortId(target.id)}` : ""}` : "-";

export const formatDetails = (details) => {
  const text = details && Object.keys(details).length > 0 ? JSON.stringify(details) : "";

  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
};

export const describeVerify = (result) =>
  result.ok
    ? `The log is intact. ${result.checked} entries checked.`
    : `The check FAILED: ${result.reason} at entry ${result.seq}, after ${result.checked} entries.`;
