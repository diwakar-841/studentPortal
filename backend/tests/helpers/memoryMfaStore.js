const blank = () => ({
  enabled: false,
  secret: null,
  pendingSecret: null,
  lastUsedStep: -1,
  failedAttempts: 0,
  lockUntil: null,
  enabledAt: null,
  recoveryCodes: []
});

export const createMemoryMfaStore = () => {
  const users = new Map();
  const key = (userId) => String(userId);

  return {
    users,

    get: async (userId) =>
      users.has(key(userId)) ? structuredClone(users.get(key(userId))) : null,

    setPending: async (userId, sealed) => {
      const mfa = users.get(key(userId)) ?? blank();

      if (mfa.enabled) return false;

      users.set(key(userId), {
        ...mfa,
        pendingSecret: sealed
      });

      return true;
    },

    enable: async (userId, { sealedSecret, step, recoveryHashes, now }) => {
      const mfa = users.get(key(userId));

      if (!mfa || mfa.enabled || mfa.pendingSecret !== sealedSecret) {
        return false;
      }

      users.set(key(userId), {
        enabled: true,
        secret: sealedSecret,
        pendingSecret: null,
        lastUsedStep: step,
        failedAttempts: 0,
        lockUntil: null,
        enabledAt: now,
        recoveryCodes: recoveryHashes.map((hash) => ({
          hash,
          usedAt: null
        }))
      });

      return true;
    },

    claimStep: async (userId, step) => {
      const mfa = users.get(key(userId));

      if (!mfa?.enabled || !(mfa.lastUsedStep < step)) {
        return false;
      }

      mfa.lastUsedStep = step;

      return true;
    },

    claimRecovery: async (userId, hash, now) => {
      const mfa = users.get(key(userId));

      const code = mfa?.enabled
        ? mfa.recoveryCodes.find((c) => c.hash === hash && !c.usedAt)
        : null;

      if (!code) return false;

      code.usedAt = now;

      return true;
    },

    recordFailure: async (userId, { now, maxAttempts, lockMs }) => {
      const mfa = users.get(key(userId));

      if (!mfa?.enabled) {
        return { failedAttempts: 0, lockUntil: null };
      }

      mfa.failedAttempts += 1;

      if (mfa.failedAttempts >= maxAttempts) {
        mfa.lockUntil = now + lockMs;
      }

      return {
        failedAttempts: mfa.failedAttempts,
        lockUntil: mfa.lockUntil
      };
    },

    clearFailures: async (userId) => {
      const mfa = users.get(key(userId));

      if (mfa) {
        Object.assign(mfa, {
          failedAttempts: 0,
          lockUntil: null
        });
      }
    },

    replaceRecoveryCodes: async (userId, hashes) => {
      const mfa = users.get(key(userId));

      if (mfa?.enabled) {
        mfa.recoveryCodes = hashes.map((hash) => ({
          hash,
          usedAt: null
        }));
      }
    },

    disable: async (userId) => {
      users.delete(key(userId));
    }
  };
};
