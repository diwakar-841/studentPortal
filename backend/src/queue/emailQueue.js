import { Queue } from "bullmq";
import IORedis from "ioredis";
import { mailIsConfigured } from "../config/mail.js";

export const EMAIL_QUEUE = "email";

let emailQueue;

const getEmailQueue = () => {
  if (!emailQueue) {
    const connection = new IORedis(process.env.REDIS_URL || "redis://localhost:6379", {
      enableOfflineQueue: false
    });
    connection.on("error", (error) => {
      console.error("Email queue redis error: ", error.message);
    });

    emailQueue = new Queue(EMAIL_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: "exponential",
          delay: 2000
        },
        removeOnComplete: {
          age: 60 * 60,
          count: 1000
        },
        removeOnFail: {
          age: 7 * 24 * 60 * 60
        }
      }
    });
  }
  return emailQueue;
};

export const queueVerificationEmail = async (email, token) => {
  if (!mailIsConfigured()) {
    return false;
  }

  await getEmailQueue().add("verification", {
    email,
    token
  });

  return true;
};

export const queueWelcomeEmail = async (email, details) => {
  if (!mailIsConfigured()) {
    return false;
  }

  await getEmailQueue().add("welcome", {
    email,
    ...details
  });

  return true;
};

export const queuePasswordResetEmail = async (email, token) => {
  if (!mailIsConfigured()) {
    return false;
  }

  await getEmailQueue().add("password-reset", {
    email,
    token
  });

  return true;
};
