import AppError from "../utils/AppError.js";
import { ACTIONS } from "../audit/actions.js";

const objectField = (body, key) => {
  const value = body?.[key];

  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new AppError(`${key} is required`, 400);

  return value;
};

const optionalName = (body) => (typeof body?.name === "string" ? body.name : undefined);

export const createPasskeyController = ({
  passkeys,
  audit = null,
  notify = async () => {},
  userOf,
  checkPassword,
  logger = null
}) => {
  const actorOf = (req) => ({
    id: req.user.userId,
    role: req.user.role ?? null,
    ip: req.ip ?? null
  });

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
    registerOptions: wrap(async (req, res) => {
      res
        .status(200)
        .json({ options: await passkeys.beginRegistration(await userOf(req.user.userId)) });
    }),

    registerVerify: wrap(async (req, res) => {
      const passkey = await passkeys.finishRegistration(
        req.user.userId,
        objectField(req.body, "response"),
        { name: optionalName(req.body) }
      );

      await audit?.tryRecord({
        actor: actorOf(req),
        action: ACTIONS.PASSKEY_ADDED,
        target: { type: "passkey", id: passkey.id }
      });
      await tell(req, {
        type: "passkey_added",
        title: "A passkey was added to your account",
        body: passkey.name
      });

      res.status(201).json({ message: "Passkey added", passkey });
    }),

    list: wrap(async (req, res) => {
      res.status(200).json({ passkeys: await passkeys.list(req.user.userId) });
    }),

    rename: wrap(async (req, res) => {
      await passkeys.rename(req.user.userId, req.params.id, optionalName(req.body));

      res.status(200).json({ message: "Passkey renamed" });
    }),

    remove: wrap(async (req, res) => {
      await checkPassword(
        req.user.userId,
        typeof req.body?.password === "string" ? req.body.password : ""
      );

      await audit?.record({
        actor: actorOf(req),
        action: ACTIONS.PASSKEY_REMOVED,
        target: { type: "passkey", id: String(req.params.id).slice(0, 64) }
      });

      await passkeys.remove(req.user.userId, req.params.id);
      await tell(req, {
        type: "passkey_removed",
        title: "A passkey was removed from your account",
        body: ""
      });

      res.status(200).json({ message: "Passkey removed" });
    })
  };
};
