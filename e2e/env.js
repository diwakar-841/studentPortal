import fs from "node:fs";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";

export const PORT = 5055;
export const ORIGIN = `http://localhost:${PORT}`;
export const DB_NAME = "student_e2e_test";

const here = (relative) => fileURLToPath(new URL(relative, import.meta.url));

const databaseUri = () => {
  let base = process.env.E2E_MONGO_URI || process.env.MONGO_URI;

  if (!base) {
    try {
      base = parseEnv(fs.readFileSync(here("../backend/.env"), "utf8")).MONGO_URI;
    } catch {
      base = undefined;
    }
  }

  if (!base) throw new Error("Set E2E_MONGO_URI, or put MONGO_URI in backend/.env");

  const url = new URL(base);
  url.pathname = `/${DB_NAME}`;
  return url.toString();
};

const redisUrl = () => process.env.E2E_REDIS_URL || "redis://localhost:6379/15";

export const e2eEnv = () => ({
  NODE_ENV: "development",
  PORT: String(PORT),
  MONGO_URI: databaseUri(),
  REDIS_URL: redisUrl(),
  JWT_SECRET: "e2e-access-secret-0123456789abcdef-ghijkl",
  JWT_REFRESH_SECRET: "e2e-refresh-secret-fedcba9876543210-lkjihg",
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64"),
  AUDIT_HMAC_KEY: Buffer.alloc(32, 4).toString("base64"),
  FRONTEND_URL: ORIGIN,
  FRONTEND_DIST: here("../frontend/dist"),
  WEBAUTHN_RP_ID: "localhost",
  WEBAUTHN_ORIGINS: ORIGIN,
  LOGIN_RATE_LIMIT_MAX: "10000",
  REGISTER_RATE_LIMIT_MAX: "10000",
  SECOND_FACTOR_RATE_LIMIT_MAX: "10000",
  ADMIN_READ_RATE_LIMIT_MAX: "10000",
  SMTP_HOST: "",
  SMTP_PORT: "",
  SMTP_USER: "",
  SMTP_PASS: ""
});

export const redisUrlForSeed = redisUrl;
