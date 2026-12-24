import Passkey from "../model/passkeyModel.js";
import WebauthnChallenge from "../model/webauthnChallengeModel.js";

const isText = (value) => typeof value === "string";

const toMs = (date) => (date ? new Date(date).getTime() : null);

const toCredential = (doc) => ({
  userId: doc.userId,
  credentialId: doc.credentialId,
  publicKey: doc.publicKey,
  alg: doc.alg,
  signCount: doc.signCount,
  name: doc.name,
  transports: doc.transports ?? [],
  aaguid: doc.aaguid ?? null,
  backupEligible: Boolean(doc.backupEligible),
  backedUp: Boolean(doc.backedUp),
  createdAt: toMs(doc.createdAt),
  lastUsedAt: toMs(doc.lastUsedAt)
});

export const createMongoChallengeStore = () => ({
  put: async ({ challenge, purpose, userId, expiresAt }) => {
    await WebauthnChallenge.create({
      _id: challenge,
      purpose,
      userId: userId == null ? null : String(userId),
      expiresAt: new Date(expiresAt)
    });
  },

  take: async (challenge) => {
    if (!isText(challenge)) return null;

    const doc = await WebauthnChallenge.findOneAndDelete({
      _id: challenge
    }).lean();

    return doc
      ? {
          challenge: doc._id,
          purpose: doc.purpose,
          userId: doc.userId ?? null,
          expiresAt: toMs(doc.expiresAt)
        }
      : null;
  }
});

export const createMongoCredentialStore = () => ({
  add: async (credential) => {
    try {
      await Passkey.create({
        ...credential,
        userId: String(credential.userId),
        createdAt: new Date(credential.createdAt)
      });

      return true;
    } catch (error) {
      if (error?.code === 11000) return false;

      throw error;
    }
  },

  findById: async (credentialId) => {
    if (!isText(credentialId)) return null;

    const doc = await Passkey.findOne({ credentialId }).lean();

    return doc ? toCredential(doc) : null;
  },

  listByUser: async (userId) =>
    (
      await Passkey.find({ userId: String(userId) })
        .sort({ createdAt: 1 })
        .lean()
    ).map(toCredential),

  countByUser: async (userId) => Passkey.countDocuments({ userId: String(userId) }),

  updateCounter: async (credentialId, { expected, signCount, backedUp, now }) => {
    if (!isText(credentialId)) return false;

    const result = await Passkey.updateOne(
      { credentialId, signCount: expected },
      {
        $set: {
          signCount,
          backedUp,
          lastUsedAt: new Date(now)
        }
      }
    );

    return result.matchedCount === 1;
  },

  rename: async (userId, credentialId, name) => {
    if (!isText(credentialId)) return false;

    const result = await Passkey.updateOne(
      { credentialId, userId: String(userId) },
      { $set: { name } }
    );

    return result.matchedCount === 1;
  },

  remove: async (userId, credentialId) => {
    if (!isText(credentialId)) return false;

    const result = await Passkey.deleteOne({
      credentialId,
      userId: String(userId)
    });

    return result.deletedCount === 1;
  }
});
