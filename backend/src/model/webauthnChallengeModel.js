import mongoose from "mongoose";

const challengeSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  purpose: { type: String, required: true },
  userId: { type: String, default: null },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } }
});

export default mongoose.model("WebauthnChallenge", challengeSchema);
