import { ACTIONS } from "./actions.js";
import { AuditError } from "./auditLog.js";

const bad = (message) => new AuditError("BAD_FILTER", message, 400);

const textOf = (query, key) => {
  const value = query[key];

  if (value === undefined) return undefined;
  if (typeof value !== "string") throw bad(`${key} must be a single value`);

  return value;
};

const numberOf = (query, key) => {
  const value = textOf(query, key);

  if (value === undefined) return undefined;
  if (!/^\d{1,16}$/.test(value)) throw bad(`${key} must be a whole number`);

  return Number(value);
};

const actorOf = (req) => ({
  id: req.user?.userId ?? null,
  role: req.user?.role ?? null,
  ip: req.ip ?? null
});

const pairOf = (query, seqKey, hashKey) => {
  const seq = numberOf(query, seqKey);
  const hash = textOf(query, hashKey);

  if (seq === undefined && hash === undefined) return null;
  if (seq === undefined || hash === undefined || !/^[0-9a-f]{64}$/.test(hash))
    throw bad(`${seqKey} and ${hashKey} go together`);

  return { seq, hash };
};

export const createAuditHandlers = (auditLog) => ({
  list: async (req, res, next) => {
    try {
      const q = req.query ?? {};

      const filter = {
        actorId: textOf(q, "actorId"),
        action: textOf(q, "action"),
        targetType: textOf(q, "targetType"),
        targetId: textOf(q, "targetId"),
        outcome: textOf(q, "outcome"),
        from: numberOf(q, "from"),
        to: numberOf(q, "to"),
        beforeSeq: numberOf(q, "beforeSeq"),
        limit: numberOf(q, "limit")
      };

      const result = await auditLog.list(filter);

      await auditLog.tryRecord({
        actor: actorOf(req),
        action: ACTIONS.AUDIT_READ,
        details: {
          filters: Object.keys(filter)
            .filter((key) => filter[key] !== undefined)
            .join(",")
        }
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  head: async (req, res, next) => {
    try {
      res.json({ head: await auditLog.head() });
    } catch (error) {
      next(error);
    }
  },

  verify: async (req, res, next) => {
    try {
      const q = req.query ?? {};

      const result = await auditLog.verify({
        anchor: pairOf(q, "anchorSeq", "anchorHash"),
        since: pairOf(q, "sinceSeq", "sinceHash")
      });

      await auditLog.tryRecord({
        actor: actorOf(req),
        action: ACTIONS.AUDIT_VERIFIED,
        outcome: result.ok ? "success" : "failure",
        details: { ok: result.ok, checked: result.checked, reason: result.reason ?? null }
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  }
});
