import AppError from "../utils/AppError.js";

const MAX_TOKEN = 2000;

const textField = (body, key, max) => {
  const value = body?.[key];

  if (typeof value !== "string" || value.length === 0 || value.length > max)
    throw new AppError(`${key} is required`, 400);

  return value;
};

const objectField = (body, key) => {
  const value = body?.[key];

  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new AppError(`${key} is required`, 400);

  return value;
};

const metaOf = (req) => ({ userAgent: req.get?.("user-agent"), ip: req.ip });

export const createSecondFactorController = ({ secondFactor, sendTokens }) => {
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

  return {
    loginMfa: wrap(async (req, res) => {
      const tokens = await secondFactor.completeTotp(
        {
          challengeToken: textField(req.body, "challengeToken", MAX_TOKEN),
          code: textField(req.body, "code", 100)
        },
        metaOf(req)
      );

      sendTokens(res, tokens);
    }),

    loginPasskeyOptions: wrap(async (req, res) => {
      const options = await secondFactor.passkeyOptions({
        challengeToken: textField(req.body, "challengeToken", MAX_TOKEN)
      });

      res.status(200).json({ options });
    }),

    loginPasskey: wrap(async (req, res) => {
      const tokens = await secondFactor.completePasskey(
        {
          challengeToken: textField(req.body, "challengeToken", MAX_TOKEN),
          response: objectField(req.body, "response")
        },
        metaOf(req)
      );

      sendTokens(res, tokens);
    }),

    passwordlessOptions: wrap(async (req, res) => {
      res.status(200).json({ options: await secondFactor.passwordlessOptions() });
    }),

    passwordlessLogin: wrap(async (req, res) => {
      const tokens = await secondFactor.completePasswordless(
        { response: objectField(req.body, "response") },
        metaOf(req)
      );

      sendTokens(res, tokens);
    })
  };
};
