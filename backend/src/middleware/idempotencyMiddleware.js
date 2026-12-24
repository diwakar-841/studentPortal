import crypto from "node:crypto";
import IdempotencyKey from "../model/idempotencyModel.js";
import { logger } from "../config/logger.js";

const KEY_PATTERN = /^[\w-]{8,64}$/;
const STALE_AFTER_MS = 30 * 1000;

const fingerprintOf = (req) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify([req.method, req.baseUrl + req.path, req.body ?? null]))
    .digest("hex");

export const idempotent = async (req, res, next) => {
  try {
    const key = req.get("Idempotency-Key");

    if (!key || !KEY_PATTERN.test(key)) {
      return res.status(400).json({
        message: "Idempotency-Key header is required (8-64 letters, digits, - or _)"
      });
    }

    const fingerprint = fingerprintOf(req);
    const scope = { user: req.user.userId, key };

    let record;

    try {
      record = await IdempotencyKey.create({ ...scope, fingerprint });
    } catch (error) {
      if (error.code !== 11000) throw error;

      const existing = await IdempotencyKey.findOne(scope);

      if (!existing) {
        return res.status(409).json({ message: "Please retry the request" });
      }

      if (existing.fingerprint !== fingerprint) {
        return res.status(422).json({
          message: "Idempotency-Key was already used with a different request"
        });
      }

      if (existing.status === "done") {
        res.set("Idempotent-Replayed", "true");
        return res.status(existing.responseStatus).json(existing.responseBody);
      }

      const takeover = await IdempotencyKey.findOneAndUpdate(
        {
          _id: existing._id,
          status: "processing",
          lockedAt: { $lt: new Date(Date.now() - STALE_AFTER_MS) }
        },
        { $set: { lockedAt: new Date() } },
        { returnDocument: "after" }
      );

      if (!takeover) {
        res.set("Retry-After", "1");
        return res.status(409).json({
          message: "A request with this Idempotency-Key is still being processed"
        });
      }

      record = takeover;
    }

    const sendJson = res.json.bind(res);

    res.json = (body) => {
      res.json = sendJson;

      const succeeded = res.statusCode >= 200 && res.statusCode < 300;

      const save = succeeded
        ? IdempotencyKey.updateOne(
            { _id: record._id },
            {
              $set: {
                status: "done",
                responseStatus: res.statusCode,
                responseBody: body
              }
            }
          )
        : IdempotencyKey.deleteOne({ _id: record._id });

      save
        .catch((error) => logger.error({ err: error }, "Could not save idempotency result"))
        .finally(() => sendJson(body));

      return res;
    };

    return next();
  } catch (error) {
    return next(error);
  }
};
