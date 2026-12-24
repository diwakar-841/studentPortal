import { logger } from "../config/logger.js";
import redisClient from "../config/redis.js";

const inFlight = new Map();

const safeRedis = async (operation, fallback) => {
  if (!redisClient.isReady) return fallback;

  try {
    return await operation();
  } catch (error) {
    logger.error({ err: error }, "Redis operation failed");
    return fallback;
  }
};

export const getVersion = async (namespace) =>
  safeRedis(async () => (await redisClient.get(`version:${namespace}`)) ?? "0", "0");

export const bumpVersion = async (namespace) =>
  safeRedis(() => redisClient.incr(`version:${namespace}`), null);

export const cached = async (key, ttlSeconds, loader) => {
  const hit = await safeRedis(() => redisClient.get(key), null);

  if (hit) {
    try {
      return JSON.parse(hit);
    } catch {
      logger.warn({ key }, "Discarding unreadable cache value");
    }
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const load = (async () => {
    try {
      const value = await loader();
      const jitter = Math.floor(Math.random() * ttlSeconds * 0.1);

      await safeRedis(
        () => redisClient.set(key, JSON.stringify(value), { EX: ttlSeconds + jitter }),
        null
      );

      return value;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, load);
  return load;
};
