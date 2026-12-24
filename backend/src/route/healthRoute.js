import express from "express";
import mongoose from "mongoose";
import redisClient from "../config/redis.js";

const router = express.Router();

export const isMongoUp = async () => {
  if (mongoose.connection.readyState !== 1) {
    return false;
  }

  try {
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
};

router.get("/health", (req, res) => {
  return res.status(200).json({
    status: "ok",
    uptime: process.uptime()
  });
});

router.get("/ready", async (req, res) => {
  const mongoUp = await isMongoUp();
  return res.status(mongoUp ? 200 : 503).json({
    status: mongoUp ? "ready" : "not_ready",
    checks: {
      mongo: mongoUp ? "up" : "down",
      redis: redisClient.isReady ? "up" : "down"
    }
  });
});

export default router;
