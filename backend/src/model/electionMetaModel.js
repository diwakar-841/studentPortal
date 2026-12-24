import mongoose from "mongoose";

const nomineeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    status: { type: String, enum: ["pending", "accepted", "declined"], default: "pending" }
  },
  { _id: false }
);

const electionMetaSchema = new mongoose.Schema(
  {
    electionId: { type: String, required: true, unique: true },
    startRule: { type: String, enum: ["atLeastTwo", "allAccept"], required: true },
    resultsMode: { type: String, enum: ["live", "manual"], required: true },
    nominees: { type: [nomineeSchema], default: [] },
    declaredAt: { type: Date, default: null }
  },
  { timestamps: true }
);

const ElectionMeta = mongoose.model("ElectionMeta", electionMetaSchema);

export default ElectionMeta;
