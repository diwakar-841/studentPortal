import mongoose from "mongoose";
import { logger } from "./logger.js";
export const connectDB = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not defined in the .env file");
  }

  await mongoose.connect(process.env.MONGO_URI);
  logger.info("MongoDB connected successfully");
};
