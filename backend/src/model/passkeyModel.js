import mongoose from "mongoose";

const passkeySchema = new mongoose.Schema({
  credentialId: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  publicKey: { type: String, required: true },
  alg: { type: Number, required: true },
  signCount: { type: Number, default: 0 },
  name: { type: String, default: "Passkey", maxlength: 60 },
  transports: { type: [String], default: [] },
  aaguid: { type: String, default: null },
  backupEligible: { type: Boolean, default: false },
  backedUp: { type: Boolean, default: false },
  createdAt: { type: Date, required: true },
  lastUsedAt: { type: Date, default: null }
});

export default mongoose.model("Passkey", passkeySchema);
