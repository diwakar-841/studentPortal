import mongoose from "mongoose";

const userKeySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    publicKey: {
      type: String,
      required: true
    },
    active: {
      type: Boolean,
      default: true
    },
    retiredAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

userKeySchema.index({ user: 1 }, { unique: true, partialFilterExpression: { active: true } });

userKeySchema.index({ user: 1, publicKey: 1 }, { unique: true });

export default mongoose.model("UserKey", userKeySchema);
