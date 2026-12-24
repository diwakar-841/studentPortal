export const hideDeleted = (query) => {
  if (query.getOptions().withDeleted) return;

  const filter = query.getFilter();

  if (Object.prototype.hasOwnProperty.call(filter, "deletedAt")) return;

  query.setQuery({ ...filter, deletedAt: null });
};

const MUST_BE_FIRST = [
  "$geoNear",
  "$search",
  "$searchMeta",
  "$vectorSearch",
  "$collStats",
  "$indexStats",
  "$currentOp",
  "$listSessions"
];

export const hideDeletedInPipeline = (pipeline, options = {}) => {
  if (options.withDeleted) return [...pipeline];

  const stage = { $match: { deletedAt: null } };
  const first = pipeline[0] && Object.keys(pipeline[0])[0];

  return MUST_BE_FIRST.includes(first)
    ? [pipeline[0], stage, ...pipeline.slice(1)]
    : [stage, ...pipeline];
};

const QUERY_OPERATIONS = [
  "countDocuments",
  "distinct",
  "find",
  "findOne",
  "findOneAndDelete",
  "findOneAndReplace",
  "findOneAndUpdate",
  "replaceOne",
  "updateOne",
  "updateMany",
  "deleteOne",
  "deleteMany"
];

export const softDeletePlugin = (schema) => {
  schema.add({
    deletedAt: { type: Date, default: null },
    deletedBy: { type: String, default: null },
    deleteReason: { type: String, default: null, maxlength: 200 }
  });

  schema.index({ deletedAt: 1 });

  for (const operation of QUERY_OPERATIONS) {
    schema.pre(operation, { query: true, document: false }, function hide() {
      hideDeleted(this);
    });
  }

  schema.pre("aggregate", function hideInPipeline() {
    const pipeline = this.pipeline();

    pipeline.splice(0, pipeline.length, ...hideDeletedInPipeline(pipeline, this.options));
  });

  schema.methods.isDeleted = function isDeleted() {
    return Boolean(this.deletedAt);
  };

  schema.statics.softDeleteById = async function softDeleteById(
    id,
    { by = null, reason = null, now = Date.now() } = {}
  ) {
    const result = await this.updateOne(
      { _id: id, deletedAt: null },
      {
        $set: {
          deletedAt: new Date(now),
          deletedBy: by == null ? null : String(by),
          deleteReason: reason == null ? null : String(reason).slice(0, 200)
        }
      }
    );

    return result.modifiedCount === 1;
  };

  schema.statics.restoreById = async function restoreById(id) {
    try {
      const result = await this.updateOne(
        { _id: id, deletedAt: { $ne: null } },
        {
          $set: {
            deletedAt: null,
            deletedBy: null,
            deleteReason: null
          }
        }
      );

      return result.modifiedCount === 1 ? "restored" : "not_found";
    } catch (error) {
      if (error?.code === 11000) return "conflict";

      throw error;
    }
  };

  schema.statics.purgeDeletedBefore = async function purgeDeletedBefore(cutoff, limit = 500) {
    const expired = await this.find({
      deletedAt: { $lt: cutoff }
    })
      .select("_id")
      .limit(limit)
      .lean();

    if (expired.length === 0) return 0;

    const result = await this.deleteMany({
      _id: { $in: expired.map((doc) => doc._id) },
      deletedAt: { $lt: cutoff }
    });

    return result.deletedCount;
  };
};
