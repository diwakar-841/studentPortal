import mongoose from "mongoose";
import User from "../model/userModel.js";
import AppError from "../utils/AppError.js";
import { canMessage } from "../service/chatService.js";

export const getPerson = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) throw new AppError("Person not found", 404);

    const person = await User.findOne({ _id: id, emailVerified: true })
      .select("name email role department")
      .lean();

    if (!person) throw new AppError("Person not found", 404);

    const isMe = String(person._id) === String(req.user.userId);

    if (!isMe && !canMessage(req.user.role, person.role)) {
      throw new AppError("You cannot view this profile", 403);
    }

    return res.status(200).json({
      person: {
        id: String(person._id),
        name: person.name,
        email: person.email,
        role: person.role,
        department: person.department ?? null
      },
      isMe,
      canMessage: !isMe
    });
  } catch (error) {
    return next(error);
  }
};
