import mongoose from "mongoose";

const { Mixed } = mongoose.Schema.Types;

const auditEntrySchema = new mongoose.Schema(
  {
    seq: { type: Number, required: true, unique: true },
    at: { type: Number, required: true },
    actor: { type: Mixed, default: null },
    action: { type: String, required: true },
    target: { type: Mixed, default: null },
    outcome: { type: String, required: true },
    details: { type: Mixed, default: {} },
    prev: { type: String, required: true },
    hash: { type: String, required: true }
  },
  {
    minimize: false,
    versionKey: false
  }
);

auditEntrySchema.index({ "actor.id": 1, seq: -1 });
auditEntrySchema.index({ "target.type": 1, "target.id": 1, seq: -1 });
auditEntrySchema.index({ action: 1, seq: -1 });

const APPEND_ONLY = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne"
];

for (const operation of APPEND_ONLY) {
  auditEntrySchema.pre(operation, { query: true, document: false }, () => {
    throw new Error("audit entries are append-only");
  });
}

export default mongoose.model("AuditEntry", auditEntrySchema);
