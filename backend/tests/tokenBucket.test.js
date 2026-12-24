import { describe, it, expect } from "vitest";
import { createTokenBucket } from "../src/utils/tokenBucket.js";

describe("token bucket", () => {
  it("allows a burst, then blocks, then refills over time", () => {
    let time = 0;
    const allow = createTokenBucket({ capacity: 3, refillPerSecond: 1, now: () => time });

    expect([allow(), allow(), allow()]).toEqual([true, true, true]);
    expect(allow()).toBe(false);

    time += 1000;
    expect(allow()).toBe(true);
    expect(allow()).toBe(false);
  });

  it("never holds more than its capacity", () => {
    let time = 0;
    const allow = createTokenBucket({ capacity: 2, refillPerSecond: 10, now: () => time });

    time += 60_000;

    expect([allow(), allow(), allow()]).toEqual([true, true, false]);
  });
});
