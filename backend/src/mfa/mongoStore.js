import User from "../model/userModel.js";

const toMs = (date) => (date ? new Date(date).getTime() : null);

export const createMongoMfaStore = () => ({
  get: async (userId) => {
    const user = await User.findById(userId).select("+mfa").lean();

    if (!user?.mfa) return null;

    const { mfa } = user;

    return {
      enabled: Boolean(mfa.enabled),
      secret: mfa.secret ?? null,
      pendingSecret: mfa.pendingSecret ?? null,
      lastUsedStep: mfa.lastUsedStep ?? -1,
      failedAttempts: mfa.failedAttempts ?? 0,
      lockUntil: toMs(mfa.lockUntil),
      enabledAt: toMs(mfa.enabledAt),
      recoveryCodes: (mfa.recoveryCodes ?? []).map(({ hash, usedAt }) => ({
        hash,
        usedAt: toMs(usedAt)
      }))
    };
  },

  setPending: async (userId, sealed) => {
    const result = await User.updateOne(
      { _id: userId, "mfa.enabled": { $ne: true } },
      { $set: { "mfa.pendingSecret": sealed } }
    );

    return result.modifiedCount === 1;
  },

  enable: async (userId, { sealedSecret, step, recoveryHashes, now }) => {
    const result = await User.updateOne(
      {
        _id: userId,
        "mfa.enabled": { $ne: true },
        "mfa.pendingSecret": sealedSecret
      },
      {
        $set: {
          "mfa.enabled": true,
          "mfa.secret": sealedSecret,
          "mfa.pendingSecret": null,
          "mfa.lastUsedStep": step,
          "mfa.failedAttempts": 0,
          "mfa.lockUntil": null,
          "mfa.enabledAt": new Date(now),
          "mfa.recoveryCodes": recoveryHashes.map((hash) => ({
            hash,
            usedAt: null
          }))
        }
      }
    );

    return result.modifiedCount === 1;
  },

  claimStep: async (userId, step) => {
    const result = await User.updateOne(
      {
        _id: userId,
        "mfa.enabled": true,
        "mfa.lastUsedStep": { $lt: step }
      },
      { $set: { "mfa.lastUsedStep": step } }
    );

    return result.modifiedCount === 1;
  },

  claimRecovery: async (userId, hash, now) => {
    const result = await User.updateOne(
      {
        _id: userId,
        "mfa.enabled": true,
        "mfa.recoveryCodes": {
          $elemMatch: { hash, usedAt: null }
        }
      },
      {
        $set: {
          "mfa.recoveryCodes.$.usedAt": new Date(now)
        }
      }
    );

    return result.modifiedCount === 1;
  },

  recordFailure: async (userId, { now, maxAttempts, lockMs }) => {
    const user = await User.findOneAndUpdate(
      { _id: userId, "mfa.enabled": true },
      { $inc: { "mfa.failedAttempts": 1 } },
      { returnDocument: "after" }
    )
      .select("+mfa")
      .lean();

    if (!user) return { failedAttempts: 0, lockUntil: null };

    const failedAttempts = user.mfa.failedAttempts;

    if (failedAttempts < maxAttempts) {
      return { failedAttempts, lockUntil: null };
    }

    const lockUntil = now + lockMs;

    await User.updateOne({ _id: userId }, { $set: { "mfa.lockUntil": new Date(lockUntil) } });

    return { failedAttempts, lockUntil };
  },

  clearFailures: async (userId) => {
    await User.updateOne(
      { _id: userId, "mfa.enabled": true },
      {
        $set: {
          "mfa.failedAttempts": 0,
          "mfa.lockUntil": null
        }
      }
    );
  },

  replaceRecoveryCodes: async (userId, hashes) => {
    await User.updateOne(
      { _id: userId, "mfa.enabled": true },
      {
        $set: {
          "mfa.recoveryCodes": hashes.map((hash) => ({
            hash,
            usedAt: null
          }))
        }
      }
    );
  },

  disable: async (userId) => {
    await User.updateOne({ _id: userId }, { $unset: { mfa: "" } });
  }
});
