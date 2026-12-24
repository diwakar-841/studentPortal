export const createTokenBucket = ({ capacity, refillPerSecond, now = Date.now }) => {
  let tokens = capacity;
  let last = now();

  return () => {
    const current = now();

    tokens = Math.min(capacity, tokens + ((current - last) / 1000) * refillPerSecond);
    last = current;

    if (tokens >= 1) {
      tokens -= 1;
      return true;
    }

    return false;
  };
};
