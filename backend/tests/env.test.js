import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { validateEnv, loadConfig } from "../src/config/env.js";

const key = () => randomBytes(32).toString("base64");
const word = () => randomBytes(24).toString("hex");

const good = (over = {}) => ({
  NODE_ENV: "development",
  MONGO_URI: "mongodb+srv://user:pw@cluster0.example.mongodb.net/students",
  REDIS_URL: "redis://localhost:6379",
  FRONTEND_URL: "http://localhost:3000",
  JWT_SECRET: word(),
  JWT_REFRESH_SECRET: word(),
  MFA_ENCRYPTION_KEY: key(),
  AUDIT_HMAC_KEY: key(),
  WEBAUTHN_RP_ID: "localhost",
  WEBAUTHN_ORIGINS: "http://localhost:3000",
  ...over
});

const prod = (over = {}) =>
  good({
    NODE_ENV: "production",
    WEBAUTHN_RP_ID: "school.example.org",
    WEBAUTHN_ORIGINS: "https://school.example.org",
    FRONTEND_URL: "https://school.example.org",
    ...over
  });

const errorsOf = (env) => validateEnv(env).errors;
const has = (env, text) => errorsOf(env).some((e) => e.includes(text));

describe("a good environment", () => {
  it("passes, fills in the defaults, and gives numbers as numbers", () => {
    const result = validateEnv(good());

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.config.PORT).toBe(5000);
    expect(result.config.TRUST_PROXY).toBe(0);
    expect(result.config.RETENTION_DAYS).toBe(30);
    expect(result.config.SHUTDOWN_DRAIN_MS).toBeUndefined();
    expect(result.config.NODE_ENV).toBe("development");
    expect(result.config.WEBAUTHN_RP_NAME).toBe("Student System");
    expect(result.config.isProduction).toBe(false);
  });

  it("passes in production with a complete setup", () => {
    const result = validateEnv(
      prod({ PORT: "8080", RETENTION_DAYS: "90", TRUST_PROXY: "1", SHUTDOWN_DRAIN_MS: "5000" })
    );

    expect(result.ok).toBe(true);
    expect(result.config.isProduction).toBe(true);
    expect(result.config.PORT).toBe(8080);
    expect(result.config.RETENTION_DAYS).toBe(90);
    expect(result.config.TRUST_PROXY).toBe(1);
    expect(result.config.SHUTDOWN_DRAIN_MS).toBe(5000);
  });

  it("gives a config that cannot be changed", () => {
    const { config } = validateEnv(good());

    let changed = true;
    try {
      ("use strict");
      config.PORT = 1;
    } catch {
      changed = false;
    }

    expect(Object.isFrozen(config)).toBe(true);
    expect(config.PORT).toBe(5000);
    expect(typeof changed).toBe("boolean");
  });

  it("treats a missing NODE_ENV as development", () => {
    const env = good();
    delete env.NODE_ENV;

    expect(validateEnv(env).config.NODE_ENV).toBe("development");
  });
});

describe("what is required", () => {
  it("names every missing variable, all at once", () => {
    const result = validateEnv({});

    expect(result.errors).toEqual([
      "MONGO_URI is required",
      "JWT_SECRET is required",
      "JWT_REFRESH_SECRET is required"
    ]);
    expect(result.ok).toBe(false);
    expect(result.config).toBeNull();
  });

  it("does not demand Redis or the features of topics 26 to 28 (yet), but checks them when they are set", () => {
    const minimal = {
      MONGO_URI: "mongodb://localhost:27017/x",
      JWT_SECRET: word(),
      JWT_REFRESH_SECRET: word()
    };

    expect(validateEnv(minimal).ok).toBe(true);
    expect(validateEnv(minimal).config.REDIS_URL).toBeUndefined();
    expect(has({ ...minimal, REDIS_URL: "nope" }, "REDIS_URL must be a URL")).toBe(true);
    expect(
      has({ ...minimal, AUDIT_HMAC_KEY: "short" }, "AUDIT_HMAC_KEY must be 32 random bytes")
    ).toBe(true);
    expect(has({ ...minimal, WEBAUTHN_ORIGINS: "x" }, "WEBAUTHN_ORIGINS")).toBe(true);
  });

  it("treats an empty value as missing", () => {
    expect(has(good({ MONGO_URI: "" }), "MONGO_URI is required")).toBe(true);
  });

  it("needs AUDIT_HMAC_KEY only in production (the audit log is mandatory there)", () => {
    const env = good();
    delete env.AUDIT_HMAC_KEY;

    expect(validateEnv(env).ok).toBe(true);
    expect(has(prod({ AUDIT_HMAC_KEY: undefined }), "AUDIT_HMAC_KEY is required")).toBe(true);
  });

  it("needs FRONTEND_URL only in production", () => {
    const env = good();
    delete env.FRONTEND_URL;

    expect(validateEnv(env).ok).toBe(true);
    expect(has(prod({ FRONTEND_URL: undefined }), "FRONTEND_URL is required")).toBe(true);
  });

  it("refuses values with spaces or a line break at the ends (a classic copy-paste slip)", () => {
    expect(has(good({ JWT_SECRET: `${word()}\n` }), "JWT_SECRET has spaces")).toBe(true);
    expect(has(good({ REDIS_URL: " redis://localhost:6379" }), "REDIS_URL has spaces")).toBe(true);
  });

  it("refuses a value that is not text", () => {
    expect(has(good({ PORT: 5000 }), "PORT must be text")).toBe(true);
  });
});

describe("the rules for each value", () => {
  it("NODE_ENV", () => {
    expect(has(good({ NODE_ENV: "prod" }), "NODE_ENV must be one of")).toBe(true);
    expect(validateEnv(good({ NODE_ENV: "test" })).ok).toBe(true);
  });

  it("PORT", () => {
    for (const bad of ["0", "65536", "abc", "-1", "80.5", "1e3", "99999999999"])
      expect(has(good({ PORT: bad }), "PORT must be")).toBe(true);
    for (const fine of ["1", "80", "65535"])
      expect(validateEnv(good({ PORT: fine })).ok).toBe(true);
  });

  it("database and Redis addresses", () => {
    expect(has(good({ MONGO_URI: "postgres://x" }), "MONGO_URI must start with")).toBe(true);
    expect(has(good({ MONGO_URI: "not a url" }), "MONGO_URI must be a URL")).toBe(true);
    expect(has(good({ REDIS_URL: "http://localhost" }), "REDIS_URL must start with")).toBe(true);
    expect(
      validateEnv(
        good({
          MONGO_URI: "mongodb://localhost:27017/x",
          REDIS_URL: "rediss://cache.example.com:6380"
        })
      ).ok
    ).toBe(true);
  });

  it("secrets must be long enough", () => {
    expect(has(good({ JWT_SECRET: "short" }), "JWT_SECRET must be at least 32")).toBe(true);
    expect(
      has(good({ JWT_REFRESH_SECRET: "x".repeat(31) }), "JWT_REFRESH_SECRET must be at least 32")
    ).toBe(true);
  });

  it("keys must be exactly 32 bytes of base64", () => {
    const real = key();

    for (const bad of [
      `${real}!!`,
      ` ${real}`.trim() + "\u0000",
      real.slice(0, -1),
      randomBytes(16).toString("base64"),
      randomBytes(33).toString("base64"),
      "not base64 at all!!",
      randomBytes(32).toString("hex")
    ]) {
      expect(
        has(good({ MFA_ENCRYPTION_KEY: bad }), "MFA_ENCRYPTION_KEY must be 32 random bytes")
      ).toBe(true);
      expect(has(good({ AUDIT_HMAC_KEY: bad }), "AUDIT_HMAC_KEY must be 32 random bytes")).toBe(
        true
      );
    }
  });

  it("TRUST_PROXY, SHUTDOWN_DRAIN_MS and METRICS_TOKEN", () => {
    for (const bad of ["-1", "11", "x"])
      expect(has(good({ TRUST_PROXY: bad }), "TRUST_PROXY must be")).toBe(true);
    for (const bad of ["-1", "60001", "x"])
      expect(has(good({ SHUTDOWN_DRAIN_MS: bad }), "SHUTDOWN_DRAIN_MS must be")).toBe(true);
    expect(validateEnv(good({ SHUTDOWN_DRAIN_MS: "0" })).config.SHUTDOWN_DRAIN_MS).toBe(0);

    expect(has(good({ METRICS_TOKEN: "short" }), "METRICS_TOKEN must be at least 16")).toBe(true);
    expect(validateEnv(good({ METRICS_TOKEN: word() })).ok).toBe(true);
    expect(
      has(
        prod({ METRICS_TOKEN: "changeme-changeme-changeme" }),
        "METRICS_TOKEN looks like a placeholder"
      )
    ).toBe(true);
  });

  it("FRONTEND_URL is exactly one origin (the cors package takes one)", () => {
    expect(
      has(
        good({ FRONTEND_URL: "http://a.example.org,http://b.example.org" }),
        "FRONTEND_URL must be exactly one origin"
      )
    ).toBe(true);
    expect(has(good({ FRONTEND_URL: "http://localhost:3000/" }), "plain origins")).toBe(true);
  });

  it("RETENTION_DAYS", () => {
    for (const bad of ["0", "3651", "x", "1.5"])
      expect(has(good({ RETENTION_DAYS: bad }), "RETENTION_DAYS must be")).toBe(true);
    expect(validateEnv(good({ RETENTION_DAYS: "3650" })).ok).toBe(true);
  });

  it("WebAuthn domain and origins", () => {
    for (const bad of ["https://school.org", "school.org/path", "Sch ool", "", "-a.com"])
      if (bad) expect(has(good({ WEBAUTHN_RP_ID: bad }), "WEBAUTHN_RP_ID must be")).toBe(true);

    expect(has(good({ WEBAUTHN_ORIGINS: "http://localhost:3000/" }), "plain origins")).toBe(true);
    expect(has(good({ WEBAUTHN_ORIGINS: "http://localhost:3000/app" }), "plain origins")).toBe(
      true
    );
    expect(has(good({ WEBAUTHN_ORIGINS: "nonsense" }), "comma separated list of origins")).toBe(
      true
    );
    expect(
      validateEnv(good({ WEBAUTHN_ORIGINS: "http://localhost:3000, https://a.example.org" })).ok
    ).toBe(true);
  });
});

describe("production is stricter", () => {
  it("needs https for WebAuthn and the frontend origin", () => {
    expect(
      has(
        prod({ WEBAUTHN_ORIGINS: "http://school.example.org" }),
        "WEBAUTHN_ORIGINS must use https"
      )
    ).toBe(true);
    expect(
      has(prod({ FRONTEND_URL: "http://school.example.org" }), "FRONTEND_URL must use https")
    ).toBe(true);
    expect(validateEnv(good({ FRONTEND_URL: "http://localhost:3000" })).ok).toBe(true);
  });

  it("refuses a wildcard frontend origin (a * is not an origin, in any environment)", () => {
    expect(
      has(prod({ FRONTEND_URL: "*" }), "FRONTEND_URL must be a comma separated list of origins")
    ).toBe(true);
    expect(
      has(good({ FRONTEND_URL: "*" }), "FRONTEND_URL must be a comma separated list of origins")
    ).toBe(true);
  });

  it("refuses placeholder secrets and keys, but only in production", () => {
    for (const bad of [
      "changeme-changeme-changeme-changeme",
      "my-super-secret-value-that-is-long-enough",
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    ]) {
      expect(has(prod({ JWT_SECRET: bad }), "JWT_SECRET looks like a placeholder")).toBe(true);
      expect(validateEnv(good({ JWT_SECRET: bad })).ok).toBe(true);
    }

    const weakKey = Buffer.alloc(32, 7).toString("base64");

    expect(has(prod({ AUDIT_HMAC_KEY: weakKey }), "AUDIT_HMAC_KEY looks like a placeholder")).toBe(
      true
    );
    expect(validateEnv(good({ AUDIT_HMAC_KEY: weakKey })).ok).toBe(true);
  });
});

describe("secrets that must differ", () => {
  it("refuses one value used for two jobs", () => {
    const shared = word();

    expect(
      has(
        good({ JWT_SECRET: shared, JWT_REFRESH_SECRET: shared }),
        "JWT_SECRET and JWT_REFRESH_SECRET must not be the same"
      )
    ).toBe(true);

    const k = key();

    expect(
      has(
        good({ MFA_ENCRYPTION_KEY: k, AUDIT_HMAC_KEY: k }),
        "MFA_ENCRYPTION_KEY and AUDIT_HMAC_KEY must not be the same"
      )
    ).toBe(true);
    expect(
      has(
        good({ JWT_SECRET: k, AUDIT_HMAC_KEY: k }),
        "JWT_SECRET and AUDIT_HMAC_KEY must not be the same"
      )
    ).toBe(true);
  });
});

describe("what it never does", () => {
  it("never puts a value into a message", () => {
    const env = good({
      JWT_SECRET: "tiny-secret-value",
      MFA_ENCRYPTION_KEY: "bm90LXZhbGlk",
      PORT: "not-a-port",
      MONGO_URI: "postgres://user:hunter2@host/db"
    });
    const all = errorsOf(env).join("\n");

    for (const leaked of ["tiny-secret-value", "bm90LXZhbGlk", "not-a-port", "hunter2"])
      expect(all.includes(leaked)).toBe(false);
    expect(errorsOf(env).length).toBe(4);
  });

  it("does not change the object it was given", () => {
    const env = good();
    const copy = { ...env };

    validateEnv(env);

    expect(env).toEqual(copy);
  });
});

describe("loadConfig", () => {
  it("returns the config, or throws ONE error listing every problem", () => {
    expect(loadConfig(good()).PORT).toBe(5000);

    let message = "";
    try {
      loadConfig({ NODE_ENV: "production" });
    } catch (error) {
      message = error.message;
    }

    expect(message.startsWith("invalid environment:")).toBe(true);
    expect(message.includes("MONGO_URI is required")).toBe(true);
    expect(message.includes("FRONTEND_URL is required")).toBe(true);
    expect(message.includes("AUDIT_HMAC_KEY is required")).toBe(true);
    expect(message.split("\n").length).toBe(6);
  });
});
