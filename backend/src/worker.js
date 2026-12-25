import "dotenv/config";
import { Worker, UnrecoverableError } from "bullmq";
import IORedis from "ioredis";
import { EMAIL_QUEUE } from "./queue/emailQueue.js";
import {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  mailIsConfigured
} from "./config/mail.js";

import { logger } from "./config/logger.js";

if (!mailIsConfigured()) {
  logger.error("SMTP is not configured. the worker cannot start");
  process.exit(1);
}

const connection = new IORedis(process.env.REDIS_URL || "redis://localhost:6379", {
  maxRetriesPerRequest: null
});

const processEmail = async (job) => {
  const { email, token } = job.data;

  try {
    if (job.name === "verification") {
      return await sendVerificationEmail(email, token);
    }
    if (job.name === "welcome") {
      return await sendWelcomeEmail(email, job.data);
    }
    if (job.name === "password-reset") {
      return await sendPasswordResetEmail(email, token);
    }
  } catch (error) {
    if (error.responseCode >= 500 && error.responseCode < 600) {
      throw new UnrecoverableError(error.message);
    }
    throw error;
  }
  throw new UnrecoverableError(`Unknown job name: ${job.name}`);
};

const worker = new Worker(EMAIL_QUEUE, processEmail, {
  connection,
  concurrency: 5
});

worker.on("completed", (job) => {
  logger.info(`Job (${job.id}) ${job.name} completed`);
});

worker.on("failed", (job, error) => {
  logger.error(
    {
      err: error,
      jobId: job?.id,
      jobName: job?.name
    },
    "Email job failed"
  );
});

worker.on("error", (error) => {
  logger.error({ err: error }, "Worker error");
});

let closing = false;

const shutdown = async (signal) => {
  if (closing) return;
  closing = true;

  logger.info(`${signal} received, waiting for active jobs to finish...`);

  const deadline = setTimeout(() => {
    logger.error("Shutdown took too long, forcing exit");
    process.exit(1);
  }, 25000);
  deadline.unref();

  try {
    await worker.close();
    await connection.quit();
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "Worker did not close cleanly");
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

logger.info("Email worker started");
