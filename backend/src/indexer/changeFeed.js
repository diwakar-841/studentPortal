import Redis from "ioredis";
import { CHANGE_CHANNEL, parseChange } from "./changeMessage.js";

export const createChangePublisher = (redisUrl) => {
  const redis = new Redis(redisUrl);
  redis.on("error", (error) => console.error("[change feed] publisher:", error.message));

  return {
    publish: (change) => redis.publish(CHANGE_CHANNEL, JSON.stringify(change)),
    close: () => redis.quit()
  };
};

export const subscribeToChanges = (redisUrl, onChange) => {
  const redis = new Redis(redisUrl);

  redis.on("error", (error) => console.error("[change feed] subscriber:", error.message));
  redis.on("message", (channel, message) => {
    const change = channel === CHANGE_CHANNEL ? parseChange(message) : null;

    if (change) onChange(change);
  });
  redis
    .subscribe(CHANGE_CHANNEL)
    .catch((error) => console.error("[change feed] subscribe failed:", error.message));

  return () => redis.quit();
};
