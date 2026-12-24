import AppError from "../utils/AppError.js";
import { ACTIONS } from "../audit/actions.js";

const field = (body, key, max) => {
  const value = body?.[key];

  if (typeof value !== "string" || value.length === 0 || value.length > max)
    throw new AppError(`${key} is required`, 400);

  return value;
};

export const createMfaController = ({
  mfa,
  audit = null,
  notify = async () => {},
  accountOf,
  checkPassword,
  logger = null
}) => {
  const actorOf = (req) => ({
    id: req.user.userId,
    role: req.user.role ?? null,
    ip: req.ip ?? null
  });
  const target = (req) => ({ type: "user", id: req.user.userId });

  const tell = async (req, note) => {
    try {
      await notify({ user: req.user.userId, ...note });
    } catch (error) {
      logger?.warn?.({ err: error }, "could not create a security notification");
    }
  };

  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

  return {
    status: wrap(async (req, res) => {
      res.status(200).json(await mfa.status(req.user.userId));
    }),

    setup: wrap(async (req, res) => {
      const { secret, otpauthUrl } = await mfa.startEnrollment(
        req.user.userId,
        await accountOf(req.user.userId)
      );

      res.status(200).json({ secret, otpauthUrl });
    }),

    confirm: wrap(async (req, res) => {
      const { recoveryCodes } = await mfa.confirmEnrollment(
        req.user.userId,
        field(req.body, "code", 100)
      );

      await audit?.tryRecord({
        actor: actorOf(req),
        action: ACTIONS.MFA_ENABLED,
        target: target(req)
      });
      await tell(req, {
        type: "mfa_enabled",
        title: "Two-step verification was turned on",
        body: "If this was not you, change your password now"
      });

      res.status(200).json({
        message:
          "Two-step verification is on. Save these recovery codes somewhere safe: they are shown only once",
        recoveryCodes
      });
    }),

    disable: wrap(async (req, res) => {
      await checkPassword(req.user.userId, field(req.body, "password", 200));
      await mfa.verifySecondFactor(req.user.userId, field(req.body, "code", 100));

      await audit?.record({
        actor: actorOf(req),
        action: ACTIONS.MFA_DISABLED,
        target: target(req)
      });

      await mfa.disable(req.user.userId);
      await tell(req, {
        type: "mfa_disabled",
        title: "Two-step verification was turned off",
        body: "If this was not you, change your password now"
      });

      res.status(200).json({ message: "Two-step verification is off" });
    }),

    regenerateCodes: wrap(async (req, res) => {
      await checkPassword(req.user.userId, field(req.body, "password", 200));
      await mfa.verifySecondFactor(req.user.userId, field(req.body, "code", 100));

      const { recoveryCodes } = await mfa.regenerateRecoveryCodes(req.user.userId);

      await audit?.tryRecord({
        actor: actorOf(req),
        action: ACTIONS.MFA_CODES_REGENERATED,
        target: target(req)
      });
      await tell(req, {
        type: "mfa_codes_regenerated",
        title: "New recovery codes were created",
        body: "The old codes no longer work"
      });

      res
        .status(200)
        .json({ message: "New recovery codes. The old ones no longer work", recoveryCodes });
    })
  };
};
