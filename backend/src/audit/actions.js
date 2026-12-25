export const ACTIONS = Object.freeze({
  AUTH_LOGIN: "auth.login",
  AUTH_LOGOUT: "auth.logout",
  AUTH_PASSWORD_CHANGED: "auth.password_changed",

  MFA_ENABLED: "mfa.enabled",
  MFA_DISABLED: "mfa.disabled",
  MFA_RECOVERY_USED: "mfa.recovery_used",
  MFA_CODES_REGENERATED: "mfa.codes_regenerated",
  MFA_LOCKED: "mfa.locked",

  PASSKEY_ADDED: "passkey.added",
  PASSKEY_REMOVED: "passkey.removed",
  PASSKEY_LOGIN: "passkey.login",
  PASSKEY_COUNTER_REPLAY: "passkey.counter_replay",

  USER_ROLE_CHANGED: "user.role_changed",
  USER_CREATED: "user.created",

  STUDENT_CREATED: "student.created",
  STUDENT_UPDATED: "student.updated",
  STUDENT_DELETED: "student.deleted",
  STUDENT_RESTORED: "student.restored",

  ELECTION_CREATED: "election.created",
  ELECTION_CANDIDACY: "election.candidacy",
  ELECTION_VOTED: "election.voted",
  ELECTION_DECLINED: "election.declined",
  ELECTION_DECLARED: "election.declared",

  RETENTION_PURGED: "retention.purged",

  AUDIT_READ: "audit.read",
  AUDIT_VERIFIED: "audit.verified"
});

const KNOWN = new Set(Object.values(ACTIONS));

export const isAction = (value) => typeof value === "string" && KNOWN.has(value);
