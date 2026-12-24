import { createAdapter } from "@socket.io/redis-adapter";
import redisClient from "./redis.js";
import { logger } from "./logger.js";

export const attachRedisAdapter = async (io) => {
  if (!redisClient.isReady) {
    logger.warn("Redis is not ready; sockets run in single-server mode");
    return async () => {};
  }

  const pubClient = redisClient.duplicate();
  const subClient = redisClient.duplicate();

  for (const client of [pubClient, subClient]) {
    client.on("error", (error) => logger.error({ err: error }, "Socket adapter Redis error"));
  }

  const close = async () => {
    await Promise.allSettled([pubClient.quit(), subClient.quit()]);
  };

  try {
    await Promise.all([pubClient.connect(), subClient.connect()]);
  } catch (error) {
    logger.error({ err: error }, "Could not start the Redis adapter; using single-server mode");
    await close();
    return async () => {};
  }

  io.adapter(createAdapter(pubClient, subClient));
  logger.info("Socket.IO Redis adapter enabled");

  return close;
};
