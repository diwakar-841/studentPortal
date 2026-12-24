export const createMemoryChallengeStore = () => {
  const records = new Map();

  return {
    records,

    put: async (record) => {
      records.set(record.challenge, { ...record });
    },

    take: async (challenge) => {
      if (typeof challenge !== "string") return null;

      const record = records.get(challenge);
      if (!record) return null;

      records.delete(challenge);

      return { ...record };
    }
  };
};

export const createMemoryCredentialStore = () => {
  const byId = new Map();

  const copy = (c) => ({ ...c, transports: [...c.transports] });

  return {
    add: async (credential) => {
      if (byId.has(credential.credentialId)) return false;

      byId.set(credential.credentialId, {
        ...copy(credential),
        userId: String(credential.userId),
        lastUsedAt: null
      });
      return true;
    },

    findById: async (credentialId) =>
      typeof credentialId === "string" && byId.has(credentialId)
        ? copy(byId.get(credentialId))
        : null,

    listByUser: async (userId) =>
      [...byId.values()]
        .filter((c) => c.userId === String(userId))
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(copy),

    countByUser: async (userId) =>
      [...byId.values()].filter((c) => c.userId === String(userId)).length,

    updateCounter: async (credentialId, { expected, signCount, backedUp, now }) => {
      const c = byId.get(credentialId);
      if (!c || c.signCount !== expected) return false;

      Object.assign(c, { signCount, backedUp, lastUsedAt: now });
      return true;
    },

    rename: async (userId, credentialId, name) => {
      const c = byId.get(credentialId);
      if (!c || c.userId !== String(userId)) return false;

      c.name = name;
      return true;
    },

    remove: async (userId, credentialId) => {
      const c = byId.get(credentialId);
      if (!c || c.userId !== String(userId)) return false;

      byId.delete(credentialId);
      return true;
    }
  };
};
