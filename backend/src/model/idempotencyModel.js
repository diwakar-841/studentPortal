import mongoose from "mongoose";

const idempotencySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    key: {
      type: String,
      required: true
    },
    fingerprint: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: ["processing", "done"],
      default: "processing"
    },
    lockedAt: {
      type: Date,
      default: Date.now
    },
    responseStatus: Number,
    responseBody: mongoose.Schema.Types.Mixed
  },
  {
    timestamps: {
      createdAt: true,
      updatedAt: false
    }
  }
);
idempotencySchema.index({ user: 1, key: 1 }, { unique: true });
idempotencySchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export default mongoose.model("IdempotencyKey", idempotencySchema);
