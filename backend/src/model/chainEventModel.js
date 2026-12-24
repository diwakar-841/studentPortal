import mongoose from "mongoose";

const chainEventSchema = new mongoose.Schema(
  {
    contract: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    blockNumber: { type: Number, required: true },
    blockHash: { type: String, required: true },
    txHash: { type: String, required: true },
    logIndex: { type: Number, required: true },
    args: { type: mongoose.Schema.Types.Mixed, required: true }
  },
  { versionKey: false }
);

chainEventSchema.index({ contract: 1, txHash: 1, logIndex: 1 }, { unique: true });

chainEventSchema.index({ contract: 1, "args.id": 1, blockNumber: 1, logIndex: 1 });
chainEventSchema.index({ contract: 1, blockNumber: 1 });

export default mongoose.model("ChainEvent", chainEventSchema);
