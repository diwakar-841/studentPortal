import "dotenv/config";
import app from "./app.js";
import { connectDB } from "./config/db.js";
import redisClient from "./config/redis.js";
import { logger } from "./config/logger.js";
import mongoose from "mongoose";
import http from "node:http";
import { initSocket, closeSocket } from "./config/socket.js";
import { attachRedisAdapter } from "./config/socketAdapter.js";
import { startResultsFeed } from "./sockets/resultsSocket.js";
import { loadConfig } from "./config/env.js";
import { createShutdown, installProcessHandlers } from "./ops/shutdown.js";
import { health } from "./ops/runtime.js";

let shutdown = null;

installProcessHandlers({
  logger,
  shutdown: (reason) => {
    if (shutdown) return shutdown(reason);

    process.exit(reason === "SIGINT" || reason === "SIGTERM" ? 0 : 1);
  }
});

const startServer = async () => {
  let config;

  try {
    config = loadConfig();
  } catch (error) {
    logger.fatal(error.message);
    process.exit(1);
  }

  try {
    await connectDB();
  } catch (error) {
    logger.error({ err: error }, "MongoDB connection failed");
    process.exit(1);
  }

  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
    logger.info("Redis connected successfully");
  } catch (error) {
    logger.error({ err: error }, "Redis unavailable; continuing without cache");
  }

  const server = http.createServer(app);
  const io = initSocket(server);
  const closeAdapter = await attachRedisAdapter(io);
  const stopResultsFeed = startResultsFeed();

  server.listen(config.PORT, () => {
    logger.info(`Server is running on port ${config.PORT}`);
  });

  const drainMs = config.SHUTDOWN_DRAIN_MS ?? (config.isProduction ? 5000 : 0);

  shutdown = createShutdown({
    server,
    logger,
    timeoutMs: 25000,
    stepTimeoutMs: 8000,

    beforeClose: async () => {
      health.startDraining();

      if (drainMs > 0) await new Promise((resolve) => setTimeout(resolve, drainMs));

      await new Promise((resolve) => closeSocket(resolve));
    },

    steps: [
      { name: "results feed", close: () => stopResultsFeed() },
      { name: "socket.io redis adapter", close: () => closeAdapter() },
      { name: "mongodb", close: () => mongoose.connection.close() },
      {
        name: "redis",
        close: async () => {
          if (redisClient.isOpen) await redisClient.quit();
        }
      }
    ]
  });
};

startServer();
