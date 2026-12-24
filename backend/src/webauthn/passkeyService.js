import { WebAuthnError } from "./webauthn.js";

export class PasskeyError extends Error {
  constructor(code, message, statusCode, reason) {
    super(message);
    this.name = "PasskeyError";
    this.code = code;
    this.statusCode = statusCode;
    this.reason = reason;
  }
}

const ERRORS = {
  CHALLENGE_INVALID: [400, "This request expired or is not valid. Please try again"],
  REGISTRATION_FAILED: [400, "The passkey could not be added"],
  AUTHENTICATION_FAILED: [401, "Passkey sign-in failed"],
  CREDENTIAL_EXISTS: [409, "This passkey is already registered"],
  TOO_MANY_PASSKEYS: [409, "You have reached the limit of passkeys"],
  NO_PASSKEYS: [400, "No passkey is set up"],
  NOT_FOUND: [404, "Passkey not found"]
};

const fail = (code, reason) => {
  const [statusCode, message] = ERRORS[code];
  throw new PasskeyError(code, message, statusCode, reason);
};

const MODES = ["second-factor", "passwordless"];

const cleanName = (name) => {
  const text =
    typeof name === "string"
      ? name
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 60)
      : "";

  return text || "Passkey";
};

const publicView = (c) => ({
  id: c.credentialId,
  name: c.name,
  transports: c.transports,
  backupEligible: c.backupEligible,
  backedUp: c.backedUp,
  createdAt: c.createdAt,
  lastUsedAt: c.lastUsedAt ?? null
});

export const createPasskeyService = ({
  webauthn,
  credentials,
  challenges,
  now = Date.now,
  challengeTtlMs = 5 * 60 * 1000,
  maxPasskeys = 10
}) => {
  const issue = async (purpose, userId) => {
    const challenge = webauthn.newChallenge();

    await challenges.put({
      challenge,
      purpose,
      userId: userId == null ? null : String(userId),
      expiresAt: now() + challengeTtlMs
    });

    return challenge;
  };

  const redeem = async (response, purpose) => {
    const challenge = webauthn.challengeOf(response?.response?.clientDataJSON);

    const record = challenge ? await challenges.take(challenge) : null;

    if (!record || record.purpose !== purpose || record.expiresAt <= now()) {
      fail("CHALLENGE_INVALID");
    }

    return record;
  };

  return {
    async beginRegistration(user) {
      const existing = await credentials.listByUser(user.id);

      if (existing.length >= maxPasskeys) {
        fail("TOO_MANY_PASSKEYS");
      }

      const challenge = await issue("register", user.id);

      return webauthn.registrationOptions({
        user,
        challenge,
        excludeCredentialIds: existing.map((c) => c.credentialId)
      });
    },

    async finishRegistration(userId, response, { name } = {}) {
      const record = await redeem(response, "register");

      if (record.userId !== String(userId)) {
        fail("CHALLENGE_INVALID", "challenge belongs to another user");
      }

      let result;

      try {
        result = webauthn.verifyRegistration({
          response,
          expectedChallenge: record.challenge
        });
      } catch (error) {
        if (error instanceof WebAuthnError) {
          fail("REGISTRATION_FAILED", error.code);
        }
        throw error;
      }

      if ((await credentials.countByUser(userId)) >= maxPasskeys) {
        fail("TOO_MANY_PASSKEYS");
      }

      const saved = {
        userId: String(userId),
        credentialId: result.credentialId,
        publicKey: result.publicKey,
        alg: result.alg,
        signCount: result.signCount,
        name: cleanName(name),
        transports: result.transports,
        aaguid: result.aaguid,
        backupEligible: result.backupEligible,
        backedUp: result.backedUp,
        createdAt: now()
      };

      if (!(await credentials.add(saved))) {
        fail("CREDENTIAL_EXISTS");
      }

      return publicView({
        ...saved,
        lastUsedAt: null
      });
    },

    async beginAuthentication({ mode, userId = null }) {
      if (!MODES.includes(mode)) {
        throw new Error("unknown mode");
      }

      if (mode === "second-factor" && userId == null) {
        throw new Error("second-factor needs a user");
      }

      let allowCredentialIds = [];

      if (mode === "second-factor") {
        allowCredentialIds = (await credentials.listByUser(userId)).map((c) => c.credentialId);

        if (allowCredentialIds.length === 0) {
          fail("NO_PASSKEYS");
        }
      }

      const challenge = await issue(
        `authenticate:${mode}`,
        mode === "second-factor" ? userId : null
      );

      return webauthn.authenticationOptions({
        challenge,
        allowCredentialIds,
        userVerification: mode === "passwordless" ? "required" : "preferred"
      });
    },

    async finishAuthentication({ mode, response }) {
      if (!MODES.includes(mode)) {
        throw new Error("unknown mode");
      }

      const record = await redeem(response, `authenticate:${mode}`);

      const credential =
        typeof response?.id === "string" ? await credentials.findById(response.id) : null;

      if (!credential) {
        fail("AUTHENTICATION_FAILED", "unknown credential");
      }

      if (record.userId !== null && record.userId !== credential.userId) {
        fail("AUTHENTICATION_FAILED", "credential belongs to another user");
      }

      let result;

      try {
        result = webauthn.verifyAuthentication({
          response,
          expectedChallenge: record.challenge,
          credential,
          requireUserVerification: mode === "passwordless"
        });
      } catch (error) {
        if (error instanceof WebAuthnError) {
          fail("AUTHENTICATION_FAILED", error.code);
        }
        throw error;
      }

      if (result.userHandle !== null && result.userHandle !== credential.userId) {
        fail("AUTHENTICATION_FAILED", "user handle mismatch");
      }

      if (mode === "passwordless" && result.userHandle === null) {
        fail("AUTHENTICATION_FAILED", "no user handle");
      }

      const moved = await credentials.updateCounter(credential.credentialId, {
        expected: credential.signCount,
        signCount: result.signCount,
        backedUp: result.backedUp,
        now: now()
      });

      if (!moved) {
        fail("AUTHENTICATION_FAILED", "counter changed underneath");
      }

      return {
        userId: credential.userId,
        credentialId: credential.credentialId,
        userVerified: result.userVerified
      };
    },

    async list(userId) {
      return (await credentials.listByUser(userId)).map(publicView);
    },

    async has(userId) {
      return (await credentials.countByUser(userId)) > 0;
    },

    async rename(userId, credentialId, name) {
      if (!(await credentials.rename(userId, String(credentialId), cleanName(name)))) {
        fail("NOT_FOUND");
      }
    },

    async remove(userId, credentialId) {
      if (!(await credentials.remove(userId, String(credentialId)))) {
        fail("NOT_FOUND");
      }
    }
  };
};
