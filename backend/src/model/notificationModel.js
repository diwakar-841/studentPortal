import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    type: {
      type: String,
      enum: [
        "new_login",
        "password_changed",
        "announcement",
        "key_changed",
        "mfa_enabled",
        "mfa_disabled",
        "mfa_recovery_used",
        "mfa_codes_regenerated",
        "passkey_added",
        "passkey_removed"
      ],
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    body: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ""
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    readAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false }
  }
);

notificationSchema.index({ user: 1, _id: -1 });

notificationSchema.index({ user: 1, readAt: 1 });

notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export default mongoose.model("Notification", notificationSchema);
