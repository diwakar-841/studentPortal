import mongoose from "mongoose";

const keyBackupSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true
    },
    v: { type: Number, required: true },
    kdf: { type: String, required: true },
    iterations: { type: Number, required: true },
    salt: { type: String, required: true },
    iv: { type: String, required: true },
    ciphertext: { type: String, required: true }
  },
  { timestamps: true }
);

export default mongoose.model("KeyBackup", keyBackupSchema);
