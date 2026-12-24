import { generateSecret, otpauthUrl, verifyTotp } from "./totp.js";
import {
  generateRecoveryCodes,
  looksLikeRecoveryCode,
  normalizeRecoveryCode
} from "./recoveryCodes.js";

export class MfaError extends Error {
  constructor(code, message, statusCode) {
    super(message);
    this.name = "MfaError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

const ERRORS = {
  ALREADY_ENABLED: [409, "Two-step verification is already on"],
  NOT_ENABLED: [400, "Two-step verification is not on"],
  NO_PENDING_ENROLLMENT: [400, "Start the setup first"],
  INVALID_CODE: [401, "Invalid code"],
  MFA_LOCKED: [429, "Too many wrong codes. Try again later"]
};

const fail = (code) => {
  const [statusCode, message] = ERRORS[code];

  throw new MfaError(code, message, statusCode);
};

export const createMfaService = ({
  store,
  box,
  issuer = "Student Portal",
  now = Date.now,
  maxAttempts = 5,
  lockMs = 15 * 60 * 1000,
  window = 1
}) => {
  const contextFor = (userId) => `mfa-secret:v1:${userId}`;

  const hashRecovery = (code) => box.keyedHash("recovery", normalizeRecoveryCode(code));

  const newRecoveryCodes = () => {
    const codes = generateRecoveryCodes();

    return {
      codes,
      hashes: codes.map(hashRecovery)
    };
  };

  return {
    async startEnrollment(userId, account) {
      const current = await store.get(userId);

      if (current?.enabled) fail("ALREADY_ENABLED");

      const secret = generateSecret();

      if (!(await store.setPending(userId, box.encrypt(secret, contextFor(userId))))) {
        fail("ALREADY_ENABLED");
      }

      return {
        secret,
        otpauthUrl: otpauthUrl({ issuer, account, secret })
      };
    },

    async confirmEnrollment(userId, code) {
      const current = await store.get(userId);

      if (current?.enabled) fail("ALREADY_ENABLED");
      if (!current?.pendingSecret) fail("NO_PENDING_ENROLLMENT");

      const secret = box.decrypt(current.pendingSecret, contextFor(userId));

      const result = verifyTotp(secret, code, {
        now: now(),
        window
      });

      if (!result.ok) fail("INVALID_CODE");

      const { codes, hashes } = newRecoveryCodes();

      const enabled = await store.enable(userId, {
        sealedSecret: current.pendingSecret,
        step: result.step,
        recoveryHashes: hashes,
        now: now()
      });

      if (!enabled) fail("NO_PENDING_ENROLLMENT");

      return { recoveryCodes: codes };
    },

    async verifySecondFactor(userId, input) {
      const current = await store.get(userId);

      if (!current?.enabled) fail("NOT_ENABLED");

      const t = now();

      if (current.lockUntil && current.lockUntil > t) {
        fail("MFA_LOCKED");
      }

      if (current.lockUntil) {
        await store.clearFailures(userId);
      }

      const text = String(input ?? "").trim();
      const digits = text.replace(/\s/g, "");

      let method = null;

      if (/^\d{6}$/.test(digits)) {
        const secret = box.decrypt(current.secret, contextFor(userId));

        const result = verifyTotp(secret, digits, {
          now: t,
          window,
          lastUsedStep: current.lastUsedStep ?? -1
        });

        if (result.ok && (await store.claimStep(userId, result.step))) {
          method = "totp";
        }
      } else if (looksLikeRecoveryCode(text)) {
        if (await store.claimRecovery(userId, hashRecovery(text), t)) {
          method = "recovery";
        }
      }

      if (!method) {
        const { lockUntil } = await store.recordFailure(userId, {
          now: t,
          maxAttempts,
          lockMs
        });

        fail(lockUntil && lockUntil > t ? "MFA_LOCKED" : "INVALID_CODE");
      }

      await store.clearFailures(userId);

      const unused = current.recoveryCodes.filter((code) => !code.usedAt).length;

      return {
        method,
        recoveryCodesLeft: method === "recovery" ? unused - 1 : unused
      };
    },

    async regenerateRecoveryCodes(userId) {
      const current = await store.get(userId);

      if (!current?.enabled) fail("NOT_ENABLED");

      const { codes, hashes } = newRecoveryCodes();

      await store.replaceRecoveryCodes(userId, hashes);

      return { recoveryCodes: codes };
    },

    async disable(userId) {
      const current = await store.get(userId);

      if (!current?.enabled) fail("NOT_ENABLED");

      await store.disable(userId);
    },

    async status(userId) {
      const current = await store.get(userId);

      return {
        enabled: Boolean(current?.enabled),
        recoveryCodesLeft: current?.enabled
          ? current.recoveryCodes.filter((code) => !code.usedAt).length
          : 0
      };
    }
  };
};
