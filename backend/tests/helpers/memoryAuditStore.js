const requireText = (value) => {
  if (typeof value !== "string") {
    throw new TypeError("filter values must be text");
  }

  return value;
};

const requireNumber = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError("filter values must be numbers");
  }

  return value;
};

export const createMemoryAuditStore = () => {
  const entries = [];

  const copy = (entry) => structuredClone(entry);

  return {
    entries,

    last: async () =>
      entries.length ? copy(entries.reduce((a, b) => (b.seq > a.seq ? b : a))) : null,

    get: async (seq) => {
      const found = entries.find((entry) => entry.seq === seq);

      return found ? copy(found) : null;
    },

    append: async (entry) => {
      if (entries.some((existing) => existing.seq === entry.seq)) {
        return false;
      }

      entries.push(copy(entry));
      return true;
    },

    range: async (fromSeq, limit) =>
      entries
        .filter((entry) => entry.seq >= fromSeq)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit)
        .map(copy),

    query: async ({
      actorId,
      action,
      targetType,
      targetId,
      outcome,
      from,
      to,
      beforeSeq,
      limit
    }) => {
      const text = (value) => (value === undefined ? undefined : requireText(value));

      const number = (value) => (value === undefined ? undefined : requireNumber(value));

      const [a, act, tt, ti, o] = [
        text(actorId),
        text(action),
        text(targetType),
        text(targetId),
        text(outcome)
      ];

      const [f, t, b, l] = [number(from), number(to), number(beforeSeq), number(limit)];

      return entries
        .filter((e) => a === undefined || e.actor?.id === a)
        .filter((e) => act === undefined || e.action === act)
        .filter((e) => tt === undefined || e.target?.type === tt)
        .filter((e) => ti === undefined || e.target?.id === ti)
        .filter((e) => o === undefined || e.outcome === o)
        .filter((e) => f === undefined || e.at >= f)
        .filter((e) => t === undefined || e.at <= t)
        .filter((e) => b === undefined || e.seq < b)
        .sort((x, y) => y.seq - x.seq)
        .slice(0, l)
        .map(copy);
    }
  };
};
