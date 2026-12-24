import AppError from "../utils/AppError.js";
import { ACTIONS } from "../audit/actions.js";

const SIGN_IN_EXPIRED = "The sign-in step expired. Please log in again";

const text = (value) => (typeof value === "string" ? value : "");

export const createSecondFactor = ({
  mfa = null,
  passkeys = null,
  challenges,
  issueSession,
  loadUser,
  audit = null,
  notify = async () => {},
  logger = null
}) => {
  const actorOf = (user, meta) => ({
    id: String(user._id),
    role: user.role ?? null,
    ip: meta?.ip ?? null
  });

  const record = (event) => audit?.tryRecord(event);

  const tell = async (user, note) => {
    try {
      await notify({ user: user._id, ...note });
    } catch (error) {
      logger?.warn?.({ err: error }, "could not create a security notification");
    }
  };

  const methodsFor = async (userId) => {
    const id = String(userId);

    const [totp, passkey] = await Promise.all([
      mfa ? mfa.status(id).then((s) => s.enabled) : false,
      passkeys ? passkeys.has(id) : false
    ]);

    return { totp, passkey };
  };

  const userFromChallenge = async (challengeToken) => {
    const id = challenges.verify(text(challengeToken));
    const user = id ? await loadUser(id) : null;

    if (!user || !user.emailVerified) throw new AppError(SIGN_IN_EXPIRED, 401);

    return user;
  };

  const failedLogin = (user, meta, method, error) =>
    record({
      actor: actorOf(user, meta),
      action: ACTIONS.AUTH_LOGIN,
      outcome: "failure",
      details: { method, reason: error?.code ?? "ERROR" }
    });

  return {
    methodsFor,

    async begin(user) {
      const { totp, passkey } = await methodsFor(user._id);

      if (!totp && !passkey) return null;

      return {
        mfaRequired: true,
        challengeToken: challenges.create(String(user._id)),
        methods: [totp && "totp", passkey && "passkey"].filter(Boolean)
      };
    },

    async completeTotp({ challengeToken, code }, meta = {}) {
      const user = await userFromChallenge(challengeToken);

      if (!mfa) throw new AppError("Two-step verification is not available", 400);

      let result;

      try {
        result = await mfa.verifySecondFactor(String(user._id), code);
      } catch (error) {
        await failedLogin(user, meta, "totp", error);

        if (error?.code === "MFA_LOCKED") {
          await record({
            actor: actorOf(user, meta),
            action: ACTIONS.MFA_LOCKED,
            target: { type: "user", id: String(user._id) },
            outcome: "denied"
          });
        }

        throw error;
      }

      if (result.method === "recovery") {
        await record({
          actor: actorOf(user, meta),
          action: ACTIONS.MFA_RECOVERY_USED,
          target: { type: "user", id: String(user._id) },
          details: { recoveryCodesLeft: result.recoveryCodesLeft }
        });

        await tell(user, {
          type: "mfa_recovery_used",
          title: "A recovery code was used to sign in",
          body: `${result.recoveryCodesLeft} recovery codes are left`
        });
      }

      await record({
        actor: actorOf(user, meta),
        action: ACTIONS.AUTH_LOGIN,
        details: { method: result.method }
      });

      return issueSession(user, meta);
    },

    async passkeyOptions({ challengeToken }) {
      const user = await userFromChallenge(challengeToken);

      if (!passkeys) throw new AppError("Passkeys are not available", 400);

      return passkeys.beginAuthentication({ mode: "second-factor", userId: String(user._id) });
    },

    async completePasskey({ challengeToken, response }, meta = {}) {
      const user = await userFromChallenge(challengeToken);

      if (!passkeys) throw new AppError("Passkeys are not available", 400);

      let result;

      try {
        result = await passkeys.finishAuthentication({ mode: "second-factor", response });

        if (result.userId !== String(user._id)) throw new AppError("Passkey sign-in failed", 401);
      } catch (error) {
        if (error?.reason === "COUNTER_REPLAY") {
          await record({
            actor: actorOf(user, meta),
            action: ACTIONS.PASSKEY_COUNTER_REPLAY,
            target: { type: "passkey", id: text(response?.id) || null },
            outcome: "denied"
          });
        }

        await failedLogin(user, meta, "passkey", error);

        throw error;
      }

      await record({
        actor: actorOf(user, meta),
        action: ACTIONS.PASSKEY_LOGIN,
        target: { type: "passkey", id: result.credentialId },
        details: { mode: "second-factor" }
      });

      return issueSession(user, meta);
    },

    async passwordlessOptions() {
      if (!passkeys) throw new AppError("Passkeys are not available", 400);

      return passkeys.beginAuthentication({ mode: "passwordless" });
    },

    async completePasswordless({ response }, meta = {}) {
      if (!passkeys) throw new AppError("Passkeys are not available", 400);

      let result;

      try {
        result = await passkeys.finishAuthentication({ mode: "passwordless", response });
      } catch (error) {
        if (error?.reason === "COUNTER_REPLAY") {
          await record({
            actor: { id: null, role: null, ip: meta?.ip ?? null },
            action: ACTIONS.PASSKEY_COUNTER_REPLAY,
            target: { type: "passkey", id: text(response?.id) || null },
            outcome: "denied"
          });
        }

        await record({
          actor: { id: null, role: null, ip: meta?.ip ?? null },
          action: ACTIONS.AUTH_LOGIN,
          outcome: "failure",
          details: { method: "passkey", reason: error?.code ?? "ERROR" }
        });

        throw error;
      }

      const user = await loadUser(result.userId);

      if (!user || !user.emailVerified) throw new AppError("Passkey sign-in failed", 401);

      await record({
        actor: actorOf(user, meta),
        action: ACTIONS.PASSKEY_LOGIN,
        target: { type: "passkey", id: result.credentialId },
        details: { mode: "passwordless" }
      });

      return issueSession(user, meta);
    }
  };
};
