import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    ciphertext: {
      type: String,
      required: true,
      maxlength: 8192
    },
    nonce: {
      type: String,
      required: true,
      match: /^[A-Za-z0-9+/]{32}$/
    },
    senderKey: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UserKey",
      required: true
    },
    recipientKey: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UserKey",
      required: true
    },
    clientId: {
      type: String,
      required: true,
      match: /^[\w-]{8,64}$/
    },
    deliveredAt: {
      type: Date,
      default: null
    },
    readAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

messageSchema.index({ conversation: 1, _id: -1 });

messageSchema.index({ conversation: 1, sender: 1, clientId: 1 }, { unique: true });

messageSchema.index({ sender: 1, nonce: 1 }, { unique: true });

messageSchema.index({ conversation: 1, readAt: 1 });
messageSchema.index({ conversation: 1, deliveredAt: 1 });

export default mongoose.model("Message", messageSchema);
