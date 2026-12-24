import { describe, it, expect } from "vitest";
import http from "node:http";
import { percentile, summarize, judge } from "../src/loadtest/stats.js";
import { runLoad } from "../src/loadtest/run.js";

const fails = async (fn) => {
  try {
    await fn();
  } catch (e) {
    return e.message;
  }
  return null;
};

describe("percentiles", () => {
  it("use the nearest-rank rule", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);

    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 99)).toBe(99);
    expect(percentile(hundred, 100)).toBe(100);
    expect(percentile(hundred, 0)).toBe(1);
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([10, 20, 30, 40], 51)).toBe(30);
    expect(percentile([7], 99)).toBe(7);
  });

  it("do not need sorted input, and do not change it", () => {
    const input = [5, 1, 4, 2, 3];

    expect(percentile(input, 100)).toBe(5);
    expect(percentile(input, 0)).toBe(1);
    expect(input).toEqual([5, 1, 4, 2, 3]);
  });

  it("say null for nothing, and refuse a silly p", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile(undefined, 50)).toBeNull();
    expect(() => percentile([1], 101)).toThrow("p must be");
    expect(() => percentile([1], -1)).toThrow("p must be");
    expect(() => percentile([1], NaN)).toThrow("p must be");
  });

  it("show what an average hides", () => {
    const latencies = [...Array(94).fill(10), ...Array(6).fill(3000)];
    const average = latencies.reduce((a, b) => a + b, 0) / latencies.length;

    expect(average > 100).toBe(true);
    expect(percentile(latencies, 50)).toBe(10);
    expect(percentile(latencies, 95)).toBe(3000);
  });
});

describe("the summary", () => {
  it("counts requests, rate, errors and percentiles", () => {
    const s = summarize({
      latencies: [10, 20, 30, 40],
      statuses: { 200: 3, 500: 1 },
      errors: 1,
      elapsedMs: 2000
    });

    expect(s.requests).toBe(5);
    expect(s.seconds).toBe(2);
    expect(s.rps).toBe(2.5);
    expect(s.errors).toBe(1);
    expect(s.errorRate).toBe(0.4);
    expect(s.latencyMs).toEqual({ min: 10, p50: 20, p95: 40, p99: 40, max: 40 });
    expect(s.statuses).toEqual({ 200: 3, 500: 1 });
  });

  it("does not count 4xx as server failures", () => {
    const s = summarize({
      latencies: [1, 1, 1, 1],
      statuses: { 200: 2, 404: 1, 429: 1 },
      errors: 0,
      elapsedMs: 1000
    });

    expect(s.errorRate).toBe(0);
  });

  it("copes with no requests at all", () => {
    const s = summarize({ latencies: [], statuses: {}, errors: 0, elapsedMs: 0 });

    expect(s.requests).toBe(0);
    expect(s.rps).toBe(0);
    expect(s.errorRate).toBe(0);
    expect(s.latencyMs.p95).toBeNull();
  });
});

describe("judging a summary", () => {
  const base = summarize({
    latencies: Array(100).fill(50),
    statuses: { 200: 100 },
    errors: 0,
    elapsedMs: 1000
  });

  it("passes when every promise is kept", () => {
    expect(judge(base, { maxP95Ms: 100, maxP99Ms: 100, maxErrorRate: 0.01, minRps: 50 })).toEqual(
      []
    );
  });

  it("names each broken promise", () => {
    const slow = summarize({
      latencies: Array(100).fill(500),
      statuses: { 200: 90, 503: 10 },
      errors: 0,
      elapsedMs: 10000
    });
    const broken = judge(slow, { maxP95Ms: 200, maxP99Ms: 300, maxErrorRate: 0.05, minRps: 100 });

    expect(broken.length).toBe(4);
    expect(broken[0].includes("p95")).toBe(true);
    expect(broken[1].includes("p99")).toBe(true);
    expect(broken[2].includes("error rate 10.00%")).toBe(true);
    expect(broken[3].includes("requests/s")).toBe(true);
  });

  it("allows exactly the limit", () => {
    expect(judge(base, { maxP95Ms: 50, maxP99Ms: 50 })).toEqual([]);
    expect(judge(base, { maxP95Ms: 49 }).length).toBe(1);
  });

  it("fails a run that completed nothing, and has a default error budget of 1 percent", () => {
    expect(judge(summarize({ latencies: [], statuses: {}, errors: 0, elapsedMs: 1000 }))).toEqual([
      "no requests were completed"
    ]);

    const bad = summarize({
      latencies: Array(98).fill(5),
      statuses: { 200: 98 },
      errors: 2,
      elapsedMs: 1000
    });
    expect(judge(bad).length).toBe(1);
  });
});

describe("the load generator", () => {
  const serve = async (handler) => {
    const server = http.createServer(handler);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));

    return {
      url: `http://127.0.0.1:${server.address().port}/x`,
      close: () =>
        new Promise((r) => {
          server.closeAllConnections();
          server.close(r);
        })
    };
  };

  it("sends requests from several users and reports what came back", async () => {
    let seen = 0;
    const s = await serve((req, res) => {
      seen += 1;
      res.end("ok");
    });

    const summary = await runLoad({ url: s.url, connections: 5, durationMs: 300 });
    await s.close();

    expect(summary.requests > 20).toBe(true);
    expect(summary.requests).toBe(seen);
    expect(summary.statuses[200]).toBe(summary.requests);
    expect(summary.errors).toBe(0);
    expect(summary.errorRate).toBe(0);
    expect(summary.latencyMs.p50 >= 0).toBe(true);
    expect(summary.rps > 0).toBe(true);
  });

  it("never runs more users at once than asked", async () => {
    let now = 0;
    let peak = 0;
    const s = await serve((req, res) => {
      now += 1;
      peak = Math.max(peak, now);
      setTimeout(() => {
        now -= 1;
        res.end("ok");
      }, 15);
    });

    await runLoad({ url: s.url, connections: 4, durationMs: 250 });
    await s.close();

    expect(peak).toBe(4);
  });

  it("counts server errors and keeps going", async () => {
    let n = 0;
    const s = await serve((req, res) => {
      n += 1;
      res.statusCode = n % 4 === 0 ? 500 : 200;
      res.end("x");
    });

    const summary = await runLoad({ url: s.url, connections: 2, durationMs: 250 });
    await s.close();

    expect(summary.statuses[500] > 0).toBe(true);
    expect(summary.errorRate > 0.2 && summary.errorRate < 0.3).toBe(true);
  });

  it("counts a slow server's timeouts as errors", async () => {
    const s = await serve(() => {});

    const summary = await runLoad({ url: s.url, connections: 2, durationMs: 150, timeoutMs: 60 });
    await s.close();

    expect(summary.errors > 0).toBe(true);
    expect(summary.latencyMs.p95).toBeNull();
    expect(judge(summary).length > 0).toBe(true);
  });

  it("counts a server that is not there as errors, and ends on time", async () => {
    const s = await serve((req, res) => res.end());
    const dead = s.url;
    await s.close();

    const started = Date.now();
    const summary = await runLoad({ url: dead, connections: 3, durationMs: 150 });

    expect(summary.errors > 0).toBe(true);
    expect(summary.requests).toBe(summary.errors);
    expect(Date.now() - started < 1500).toBe(true);
  });

  it("sends the headers it was given", async () => {
    let auth;
    const s = await serve((req, res) => {
      auth = req.headers.authorization;
      res.end("ok");
    });

    await runLoad({
      url: s.url,
      connections: 1,
      durationMs: 50,
      headers: { authorization: "Bearer abc" }
    });
    await s.close();

    expect(auth).toBe("Bearer abc");
  });

  it("refuses silly settings", async () => {
    expect(await fails(() => runLoad({ url: "ftp://x" }))).toBe("url must be http or https");
    expect(await fails(() => runLoad({ url: "http://127.0.0.1:1", connections: 0 }))).toBe(
      "connections must be 1 to 1000"
    );
    expect(await fails(() => runLoad({ url: "http://127.0.0.1:1", connections: 1.5 }))).toBe(
      "connections must be 1 to 1000"
    );
    expect(await fails(() => runLoad({ url: "http://127.0.0.1:1", connections: 5000 }))).toBe(
      "connections must be 1 to 1000"
    );
    expect(await fails(() => runLoad({ url: "http://127.0.0.1:1", durationMs: 0 }))).toBe(
      "duration must be positive"
    );
    expect(await fails(() => runLoad({ url: "nonsense" }))).not.toBeNull();
  });
});
