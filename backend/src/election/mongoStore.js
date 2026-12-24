import ElectionMeta from "../model/electionMetaModel.js";

const toMeta = (doc) =>
  doc && {
    electionId: doc.electionId,
    startRule: doc.startRule,
    resultsMode: doc.resultsMode,
    declared: doc.declaredAt !== null,
    nominees: doc.nominees.map((n) => ({
      userId: String(n.user),
      name: n.name,
      email: n.email,
      status: n.status
    }))
  };

export const createMongoStore = () => ({
  create: async ({ electionId, startRule, resultsMode, nominees }) =>
    toMeta(
      await ElectionMeta.create({
        electionId,
        startRule,
        resultsMode,
        nominees: nominees.map((n) => ({ user: n.userId, name: n.name, email: n.email }))
      })
    ),

  get: async (electionId) => toMeta(await ElectionMeta.findOne({ electionId }).lean()),

  getMany: async (ids) =>
    new Map(
      (await ElectionMeta.find({ electionId: { $in: ids } }).lean()).map((doc) => [
        doc.electionId,
        toMeta(doc)
      ])
    ),

  setStatus: async (electionId, userId, status) =>
    (
      await ElectionMeta.updateOne(
        { electionId, nominees: { $elemMatch: { user: userId, status: "pending" } } },
        { $set: { "nominees.$.status": status } }
      )
    ).modifiedCount > 0,

  declare: async (electionId) =>
    (
      await ElectionMeta.updateOne(
        { electionId, declaredAt: null },
        { $set: { declaredAt: new Date() } }
      )
    ).modifiedCount > 0
});
