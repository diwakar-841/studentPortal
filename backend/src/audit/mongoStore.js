import AuditEntry from "../model/auditEntryModel.js";

const text = (value) => {
  if (typeof value !== "string") throw new TypeError("filter values must be text");

  return value;
};

const number = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new TypeError("filter values must be numbers");

  return value;
};

const toEntry = (doc) => ({
  seq: doc.seq,
  at: doc.at,
  actor: doc.actor ?? null,
  action: doc.action,
  target: doc.target ?? null,
  outcome: doc.outcome,
  details: doc.details ?? {},
  prev: doc.prev,
  hash: doc.hash
});

export const createMongoAuditStore = () => ({
  last: async () => {
    const doc = await AuditEntry.findOne().sort({ seq: -1 }).lean();

    return doc ? toEntry(doc) : null;
  },

  get: async (seq) => {
    if (!Number.isSafeInteger(seq)) return null;

    const doc = await AuditEntry.findOne({ seq }).lean();

    return doc ? toEntry(doc) : null;
  },

  append: async (entry) => {
    try {
      await AuditEntry.create(entry);

      return true;
    } catch (error) {
      if (error?.code === 11000) return false;

      throw error;
    }
  },

  range: async (fromSeq, limit) =>
    (
      await AuditEntry.find({ seq: { $gte: fromSeq } })
        .sort({ seq: 1 })
        .limit(limit)
        .lean()
    ).map(toEntry),

  query: async ({ actorId, action, targetType, targetId, outcome, from, to, beforeSeq, limit }) => {
    const filter = {};

    if (actorId !== undefined) filter["actor.id"] = text(actorId);
    if (action !== undefined) filter.action = text(action);
    if (targetType !== undefined) filter["target.type"] = text(targetType);
    if (targetId !== undefined) filter["target.id"] = text(targetId);
    if (outcome !== undefined) filter.outcome = text(outcome);
    if (from !== undefined || to !== undefined)
      filter.at = {
        ...(from !== undefined && { $gte: number(from) }),
        ...(to !== undefined && { $lte: number(to) })
      };
    if (beforeSeq !== undefined) filter.seq = { $lt: number(beforeSeq) };

    return (await AuditEntry.find(filter).sort({ seq: -1 }).limit(number(limit)).lean()).map(
      toEntry
    );
  }
});
