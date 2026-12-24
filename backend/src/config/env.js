const PLACEHOLDERS = [
  "changeme",
  "change-me",
  "secret",
  "password",
  "example",
  "your-secret",
  "yoursecret",
  "test",
  "todo",
  "xxxxxxxx"
];

const isPlaceholder = (value) => {
  const flat = value.toLowerCase();

  return PLACEHOLDERS.some((word) => flat.includes(word)) || new Set(flat).size < 6;
};

const key32 = (name) => (value, ctx) => {
  const bytes = Buffer.from(value, "base64");

  if (bytes.length !== 32 || bytes.toString("base64") !== value)
    return `${name} must be 32 random bytes, base64 encoded`;
  if (ctx.production && isPlaceholder(value)) return `${name} looks like a placeholder`;

  return null;
};

const secret =
  (name, min = 32) =>
  (value, ctx) => {
    if (value.length < min) return `${name} must be at least ${min} characters`;
    if (ctx.production && isPlaceholder(value)) return `${name} looks like a placeholder`;

    return null;
  };

const integer = (name, low, high) => (value) =>
  /^\d{1,9}$/.test(value) && Number(value) >= low && Number(value) <= high
    ? null
    : `${name} must be a whole number from ${low} to ${high}`;

const oneOf = (name, list) => (value) =>
  list.includes(value) ? null : `${name} must be one of: ${list.join(", ")}`;

const url = (name, protocols) => (value) => {
  let parsed;

  try {
    parsed = new URL(value);
  } catch {
    return `${name} must be a URL`;
  }

  return protocols.includes(parsed.protocol)
    ? null
    : `${name} must start with ${protocols.join(" or ")}`;
};

const origins =
  (name, { single = false } = {}) =>
  (value, ctx) => {
    const list = value.split(",").map((item) => item.trim());

    if (single && list.length !== 1) return `${name} must be exactly one origin`;

    for (const item of list) {
      let parsed;

      try {
        parsed = new URL(item);
      } catch {
        return `${name} must be a comma separated list of origins`;
      }

      if (parsed.origin !== item)
        return `${name} entries must be plain origins, with no path or trailing slash`;
      if (ctx.production && parsed.protocol !== "https:")
        return `${name} must use https in production`;
    }

    return null;
  };

export const SPEC = [
  {
    name: "NODE_ENV",
    fallback: "development",
    check: oneOf("NODE_ENV", ["development", "test", "production"])
  },
  { name: "PORT", fallback: "5000", number: true, check: integer("PORT", 1, 65535) },
  { name: "TRUST_PROXY", fallback: "0", number: true, check: integer("TRUST_PROXY", 0, 10) },
  { name: "MONGO_URI", required: true, check: url("MONGO_URI", ["mongodb:", "mongodb+srv:"]) },
  { name: "JWT_SECRET", required: true, check: secret("JWT_SECRET") },
  { name: "JWT_REFRESH_SECRET", required: true, check: secret("JWT_REFRESH_SECRET") },
  {
    name: "FRONTEND_URL",
    required: "production",
    check: origins("FRONTEND_URL", { single: true })
  },

  { name: "REDIS_URL", check: url("REDIS_URL", ["redis:", "rediss:"]) },

  { name: "MFA_ENCRYPTION_KEY", check: key32("MFA_ENCRYPTION_KEY") },

  { name: "AUDIT_HMAC_KEY", required: "production", check: key32("AUDIT_HMAC_KEY") },
  {
    name: "WEBAUTHN_RP_ID",
    check: (value) =>
      /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(value)
        ? null
        : "WEBAUTHN_RP_ID must be a bare domain name, like example.com"
  },
  { name: "WEBAUTHN_ORIGINS", check: origins("WEBAUTHN_ORIGINS") },
  {
    name: "WEBAUTHN_RP_NAME",
    fallback: "Student System",
    check: (value) => (value.length <= 100 ? null : "WEBAUTHN_RP_NAME is too long")
  },
  {
    name: "RETENTION_DAYS",
    fallback: "30",
    number: true,
    check: integer("RETENTION_DAYS", 1, 3650)
  },

  { name: "METRICS_TOKEN", check: secret("METRICS_TOKEN", 16) },
  { name: "SHUTDOWN_DRAIN_MS", number: true, check: integer("SHUTDOWN_DRAIN_MS", 0, 60000) }
];

const MUST_DIFFER = ["JWT_SECRET", "JWT_REFRESH_SECRET", "MFA_ENCRYPTION_KEY", "AUDIT_HMAC_KEY"];

export const validateEnv = (env) => {
  const errors = [];
  const config = {};

  const mode = env.NODE_ENV === undefined || env.NODE_ENV === "" ? "development" : env.NODE_ENV;
  const ctx = { production: mode === "production" };

  for (const item of SPEC) {
    const raw = env[item.name];
    const missing = raw === undefined || raw === "";

    if (missing) {
      if (item.required === true || (item.required === "production" && ctx.production))
        errors.push(`${item.name} is required`);
      else if (item.fallback !== undefined) config[item.name] = item.fallback;

      continue;
    }

    if (typeof raw !== "string") {
      errors.push(`${item.name} must be text`);
      continue;
    }

    if (raw !== raw.trim()) {
      errors.push(`${item.name} has spaces or a line break at its ends`);
      continue;
    }

    const problem = item.check(raw, ctx);

    if (problem) errors.push(problem);
    else config[item.name] = raw;
  }

  for (let i = 0; i < MUST_DIFFER.length; i += 1) {
    for (let j = i + 1; j < MUST_DIFFER.length; j += 1) {
      const [a, b] = [MUST_DIFFER[i], MUST_DIFFER[j]];

      if (env[a] && env[a] === env[b]) errors.push(`${a} and ${b} must not be the same value`);
    }
  }

  for (const item of SPEC)
    if (item.number && config[item.name] !== undefined)
      config[item.name] = Number(config[item.name]);

  return {
    ok: errors.length === 0,
    errors,
    config: errors.length === 0 ? Object.freeze({ ...config, isProduction: ctx.production }) : null
  };
};

export const loadConfig = (env = process.env) => {
  const result = validateEnv(env);

  if (!result.ok) throw new Error(`invalid environment:\n - ${result.errors.join("\n - ")}`);

  return result.config;
};
