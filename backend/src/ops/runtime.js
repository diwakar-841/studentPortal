import mongoose from "mongoose";
import { logger } from "../config/logger.js";
import { createRegistry } from "./metrics.js";
import { createHealth } from "./health.js";

export const registry = createRegistry();

export const health = createHealth({
  logger,
  checks: {
    mongo: async () => {
      if (mongoose.connection.readyState !== 1) throw new Error("not connected");

      await mongoose.connection.db.admin().ping();
    }
  }
});
