import mongoose from "mongoose";

const indexedBlockSchema = new mongoose.Schema(
  {
    contract: { type: String, required: true, lowercase: true, trim: true },
    number: { type: Number, required: true },
    hash: { type: String, required: true }
  },
  { versionKey: false }
);

indexedBlockSchema.index({ contract: 1, number: 1 }, { unique: true });

export default mongoose.model("IndexedBlock", indexedBlockSchema);
