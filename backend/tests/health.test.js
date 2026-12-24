import { describe, it, expect } from "vitest";
import { createHealth } from "../src/ops/health.js";

const fakeRes = () => {
  const res = {
    code: null,
    body: null,
    status(c) {
      res.code = c;
      return res;
    },
    json(b) {
      res.body = b;
      return res;
    }
  };
  return res;
};

const clock = () => {
  const c = { t: 1000, now: () => c.t, advance: (ms) => (c.t += ms) };
  return c;
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe("liveness", () => {
  it("answers 200 without asking anything else", () => {
    let asked = 0;
    const health = createHealth({ checks: { mongo: async () => (asked += 1) } });
    const res = fakeRes();

    health.live({}, res);

    expect(res.code).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(asked).toBe(0);
  });
});

describe("readiness", () => {
  it("is 200 when every check passes, with the time each took (the clock is shared, so both see 5)", async () => {
    const c = clock();
    const health = createHealth({
      checks: {
        mongo: async () => {
          c.advance(5);
        },
        redis: async () => {}
      },
      now: c.now
    });
    const res = fakeRes();

    await health.ready({}, res, () => {});

    expect(res.code).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.checks).toEqual({ mongo: { ok: true, ms: 5 }, redis: { ok: true, ms: 5 } });
  });

  it("is 503 when one check fails, and names it", async () => {
    const health = createHealth({
      checks: {
        mongo: async () => {},
        redis: async () => {
          throw new Error("connect ECONNREFUSED 10.0.0.7:6379 password=hunter2");
        }
      }
    });
    const res = fakeRes();

    await health.ready({}, res, () => {});

    expect(res.code).toBe(503);
    expect(res.body.status).toBe("unavailable");
    expect(res.body.checks.mongo.ok).toBe(true);
    expect(res.body.checks.redis).toEqual({ ok: false, reason: "failed" });
  });

  it("never shows the reason for a failure to the caller, but does log it", async () => {
    const logged = [];
    const health = createHealth({
      checks: {
        redis: async () => {
          throw new Error("secret detail 10.0.0.7");
        }
      },
      logger: { warn: (...a) => logged.push(a) }
    });
    const res = fakeRes();

    await health.ready({}, res, () => {});

    expect(JSON.stringify(res.body).includes("secret detail")).toBe(false);
    expect(JSON.stringify(res.body).includes("10.0.0.7")).toBe(false);
    expect(logged.length).toBe(1);
    expect(logged[0][1]).toBe("readiness check failed");
    expect(logged[0][0].check).toBe("redis");
  });

  it("counts a check that never answers as a failure after the timeout", async () => {
    const health = createHealth({ checks: { mongo: () => new Promise(() => {}) }, timeoutMs: 20 });
    const res = fakeRes();

    await health.ready({}, res, () => {});

    expect(res.code).toBe(503);
    expect(res.body.checks.mongo).toEqual({ ok: false, reason: "timeout" });
  });

  it("copes with a check that throws at once, even without being async", async () => {
    const health = createHealth({
      checks: {
        a: () => {
          throw new Error("sync");
        }
      }
    });
    const res = fakeRes();

    await health.ready({}, res, () => {});

    expect(res.code).toBe(503);
    expect(res.body.checks.a.reason).toBe("failed");
  });

  it("runs the checks together, not one after the other", async () => {
    const health = createHealth({
      checks: { a: () => wait(60), b: () => wait(60), c: () => wait(60) },
      timeoutMs: 500,
      cacheMs: 0
    });
    const started = Date.now();

    await health.ready({}, fakeRes(), () => {});

    expect(Date.now() - started < 150).toBe(true);
  });

  it("does not ask the database again within the cache time, and does after it", async () => {
    const c = clock();
    let asked = 0;
    const health = createHealth({
      checks: {
        mongo: async () => {
          asked += 1;
        }
      },
      cacheMs: 1000,
      now: c.now
    });

    await health.ready({}, fakeRes(), () => {});
    c.advance(500);
    await health.ready({}, fakeRes(), () => {});

    expect(asked).toBe(1);

    c.advance(500);
    await health.ready({}, fakeRes(), () => {});

    expect(asked).toBe(2);
  });

  it("shares one check between probes that arrive together", async () => {
    let asked = 0;
    const health = createHealth({
      checks: {
        mongo: async () => {
          asked += 1;
          await wait(20);
        }
      }
    });

    await Promise.all([1, 2, 3, 4, 5].map(() => health.ready({}, fakeRes(), () => {})));

    expect(asked).toBe(1);
  });

  it("notices recovery as soon as the cache has expired", async () => {
    const c = clock();
    let up = false;
    const health = createHealth({
      checks: {
        mongo: async () => {
          if (!up) throw new Error("down");
        }
      },
      cacheMs: 1000,
      now: c.now
    });

    const first = fakeRes();
    await health.ready({}, first, () => {});
    expect(first.code).toBe(503);

    up = true;
    c.advance(1000);

    const second = fakeRes();
    await health.ready({}, second, () => {});
    expect(second.code).toBe(200);
  });

  it("says 'shutting down' at once while draining, without asking the checks", async () => {
    let asked = 0;
    const health = createHealth({
      checks: {
        mongo: async () => {
          asked += 1;
        }
      }
    });

    health.startDraining();

    const res = fakeRes();
    await health.ready({}, res, () => {});

    expect(res.code).toBe(503);
    expect(res.body).toEqual({ status: "shutting_down" });
    expect(asked).toBe(0);
  });

  it("is ready with no checks at all", async () => {
    const res = fakeRes();

    await createHealth({ checks: {} }).ready({}, res, () => {});

    expect(res.code).toBe(200);
  });
});
