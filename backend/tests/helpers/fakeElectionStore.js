export const createFakeElectionStore = () => {
  const metas = new Map();

  const view = (meta) =>
    meta && {
      ...meta,
      declared: meta.declaredAt !== null,
      nominees: meta.nominees.map((n) => ({ ...n }))
    };

  return {
    create: async ({ electionId, startRule, resultsMode, nominees }) => {
      metas.set(electionId, {
        electionId,
        startRule,
        resultsMode,
        declaredAt: null,
        nominees: nominees.map((n) => ({ ...n, status: "pending" }))
      });

      return view(metas.get(electionId));
    },

    get: async (electionId) => view(metas.get(electionId) ?? null),

    getMany: async (ids) =>
      new Map(ids.filter((id) => metas.has(id)).map((id) => [id, view(metas.get(id))])),

    setStatus: async (electionId, userId, status) => {
      const nominee = metas.get(electionId)?.nominees.find((n) => n.userId === userId);

      if (!nominee || nominee.status !== "pending") return false;

      nominee.status = status;

      return true;
    },

    declare: async (electionId) => {
      const meta = metas.get(electionId);

      if (!meta || meta.declaredAt !== null) return false;

      meta.declaredAt = new Date();

      return true;
    }
  };
};
