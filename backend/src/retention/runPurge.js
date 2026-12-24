import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { logger } from "../config/logger.js";
import { loadConfig } from "../config/env.js";
import Student from "../model/studentModel.js";
import { audit } from "../security/index.js";
import { purgeExpired } from "../softDelete/retention.js";

const main = async () => {
  const config = loadConfig();

  await connectDB();

  const results = await purgeExpired({
    targets: [{ name: "student", model: Student }],
    retentionDays: config.RETENTION_DAYS,
    audit,
    logger
  });

  logger.info({ results }, "purge finished");

  await mongoose.connection.close();

  return results.every((result) => !result.error);
};

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((error) => {
    logger.fatal({ err: error }, "purge failed");
    process.exit(1);
  });
