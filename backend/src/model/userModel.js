import mongoose from "mongoose";

const mfaSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    secret: { type: String, default: null },
    pendingSecret: { type: String, default: null },
    lastUsedStep: { type: Number, default: -1 },
    failedAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    enabledAt: { type: Date, default: null },
    recoveryCodes: [
      {
        _id: false,
        hash: { type: String, required: true },
        usedAt: { type: Date, default: null }
      }
    ]
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },
    password: {
      type: String,
      required: true,
      select: false
    },
    role: {
      type: String,
      enum: ["user", "teacher", "admin"],
      default: "user"
    },
    department: {
      type: String,
      enum: ["BSC", "BCA", "BTECH"],
      default: null
    },
    personalEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: null
    },
    school: {
      type: String,
      trim: true,
      default: null
    },
    mustChangePassword: {
      type: Boolean,
      default: false
    },
    resetPasswordToken: {
      type: String,
      default: null,
      select: false
    },
    resetPasswordTokenExpires: {
      type: Date,
      default: null,
      select: false
    },
    emailVerified: {
      type: Boolean,
      default: false
    },
    emailVerificationToken: {
      type: String,
      default: null,
      select: false
    },
    emailVerificationTokenExpires: {
      type: Date,
      default: null,
      select: false
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false
    },
    lockUntil: {
      type: Date,
      default: null,
      select: false
    },
    lastSeenAt: {
      type: Date,
      default: null
    },
    mfa: {
      type: mfaSchema,
      select: false,
      default: undefined
    }
  },
  {
    timestamps: true
  }
);

const User = mongoose.model("User", userSchema);

export default User;
