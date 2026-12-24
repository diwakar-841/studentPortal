import { describe, it, expect } from "vitest";
import { EventEmitter } from "node:events";
import { createRegistry, routeLabel, httpMetrics, metricsHandler } from "../src/ops/metrics.js";

const fails = (fn) => {
  try {
    fn();
  } catch {
    return true;
  }
  return false;
};
const lines = (registry) => registry.render().split("\n");

describe("counters", () => {
  it("count up, per label combination", () => {
    const r = createRegistry();
    const c = r.counter("jobs_total", "Jobs done", ["queue", "result"]);

    c.inc({ queue: "mail", result: "ok" });
    c.inc({ queue: "mail", result: "ok" }, 2);
    c.inc({ queue: "mail", result: "failed" });

    expect(lines(r).includes('jobs_total{queue="mail",result="ok"} 3')).toBe(true);
    expect(lines(r).includes('jobs_total{queue="mail",result="failed"} 1')).toBe(true);
    expect(lines(r).includes("# HELP jobs_total Jobs done")).toBe(true);
    expect(lines(r).includes("# TYPE jobs_total counter")).toBe(true);
  });

  it("without labels print no braces, and refuse to go down", () => {
    const r = createRegistry();
    const c = r.counter("restarts_total", "x");

    c.inc();
    expect(lines(r).includes("restarts_total 1")).toBe(true);

    expect(fails(() => c.inc({}, -1))).toBe(true);
    expect(fails(() => c.inc({}, NaN))).toBe(true);
  });

  it("refuse a missing or an unknown label", () => {
    const c = createRegistry().counter("x_total", "x", ["a"]);

    expect(fails(() => c.inc({}))).toBe(true);
    expect(fails(() => c.inc({ a: "1", b: "2" }))).toBe(true);
  });
});

describe("gauges", () => {
  it("go up, down and to a value", () => {
    const r = createRegistry();
    const g = r.gauge("connected", "Sockets");

    g.inc();
    g.inc({}, 4);
    g.dec();
    expect(lines(r).includes("connected 4")).toBe(true);

    g.set({}, 10);
    expect(lines(r).includes("connected 10")).toBe(true);
    expect(lines(r).includes("# TYPE connected gauge")).toBe(true);
  });
});

describe("histograms", () => {
  it("print cumulative buckets, a total and a count", () => {
    const r = createRegistry();
    const h = r.histogram("latency_seconds", "Latency", ["route"], [0.1, 0.5, 1]);

    for (const v of [0.05, 0.1, 0.3, 0.7, 5]) h.observe({ route: "/a" }, v);

    const out = lines(r);

    expect(out.includes('latency_seconds_bucket{route="/a",le="0.1"} 2')).toBe(true);
    expect(out.includes('latency_seconds_bucket{route="/a",le="0.5"} 3')).toBe(true);
    expect(out.includes('latency_seconds_bucket{route="/a",le="1"} 4')).toBe(true);
    expect(out.includes('latency_seconds_bucket{route="/a",le="+Inf"} 5')).toBe(true);
    expect(out.includes('latency_seconds_sum{route="/a"} 6.15')).toBe(true);
    expect(out.includes('latency_seconds_count{route="/a"} 5')).toBe(true);
    expect(out.includes("# TYPE latency_seconds histogram")).toBe(true);
  });

  it("ignore values that make no sense", () => {
    const r = createRegistry();
    const h = r.histogram("l_seconds", "x", [], [1]);

    h.observe({}, NaN);
    h.observe({}, -1);
    h.observe({}, Infinity);

    expect(r.render().includes("l_seconds_count")).toBe(false);
  });

  it("need increasing buckets", () => {
    expect(fails(() => createRegistry().histogram("a", "x", [], [1, 1]))).toBe(true);
    expect(fails(() => createRegistry().histogram("a", "x", [], [2, 1]))).toBe(true);
    expect(fails(() => createRegistry().histogram("a", "x", [], []))).toBe(true);
    expect(fails(() => createRegistry().histogram("a", "x", [], [1, NaN]))).toBe(true);
  });
});

describe("names, labels and escaping", () => {
  it("refuse bad metric names, repeated names and bad labels", () => {
    const r = createRegistry();

    expect(fails(() => r.counter("bad name", "x"))).toBe(true);
    expect(fails(() => r.counter("1abc", "x"))).toBe(true);
    expect(fails(() => r.counter("ok_total", "x", ["bad-label"]))).toBe(true);
    expect(fails(() => r.counter("ok_total", "x", ["le"]))).toBe(true);
    expect(fails(() => r.counter("ok_total", "x", ["__x"]))).toBe(true);

    r.counter("ok_total", "x");
    expect(fails(() => r.counter("ok_total", "again"))).toBe(true);
  });

  it("escape quotes, backslashes and line breaks in label values, so nobody can forge a line", () => {
    const r = createRegistry();
    r.counter("hits_total", "x", ["path"]).inc({ path: 'a"b\\c\nfake_metric 1' });

    const out = r.render();

    expect(out.includes('hits_total{path="a\\"b\\\\c\\nfake_metric 1"} 1')).toBe(true);
    expect(lines(r).some((l) => l.startsWith("fake_metric"))).toBe(false);
  });

  it("escape line breaks in the help text", () => {
    const r = createRegistry();
    r.counter("a_total", "line one\nline two");

    expect(lines(r).includes("# HELP a_total line one\\nline two")).toBe(true);
  });
});

describe("the cap on label combinations", () => {
  it("stops adding series, keeps counting the old ones, and says how many samples were dropped", () => {
    const r = createRegistry({ maxSeries: 3 });
    const c = r.counter("by_user_total", "x", ["user"]);

    for (const id of ["a", "b", "c", "d", "e"]) c.inc({ user: id });
    c.inc({ user: "a" });

    const out = lines(r);

    expect(out.includes('by_user_total{user="a"} 2')).toBe(true);
    expect(out.some((l) => l.startsWith('by_user_total{user="d"'))).toBe(false);
    expect(out.includes("metrics_dropped_samples_total 2")).toBe(true);
  });

  it("applies to histograms and gauges too", () => {
    const r = createRegistry({ maxSeries: 1 });
    const h = r.histogram("h_seconds", "x", ["r"], [1]);
    const g = r.gauge("g", "x", ["r"]);

    h.observe({ r: "a" }, 0.5);
    h.observe({ r: "b" }, 0.5);
    g.set({ r: "a" }, 1);
    g.set({ r: "b" }, 1);

    expect(lines(r).includes("metrics_dropped_samples_total 2")).toBe(true);
  });
});

describe("the route label", () => {
  it("uses the route pattern, never the real URL", () => {
    expect(
      routeLabel({
        baseUrl: "/api/students",
        route: { path: "/:id" },
        originalUrl: "/api/students/66b1"
      })
    ).toBe("/api/students/:id");
    expect(routeLabel({ route: { path: "/health/live" } })).toBe("/health/live");
    expect(routeLabel({ baseUrl: "", route: { path: "/" } })).toBe("/");
  });

  it("says 'unmatched' for requests no route took (scanners can invent a million URLs)", () => {
    expect(routeLabel({ originalUrl: "/wp-admin/xyz" })).toBe("unmatched");
    expect(routeLabel({ route: { path: /regex/ }, baseUrl: "/x" })).toBe("/xunknown");
  });
});

describe("the HTTP middleware", () => {
  const fakeRes = (statusCode = 200) => Object.assign(new EventEmitter(), { statusCode });

  const setup = () => {
    const r = createRegistry();
    const clock = { t: 0 };
    const mw = httpMetrics(r, { now: () => clock.t });

    return { r, clock, mw };
  };

  it("counts the request by method, route and status, and times it in seconds", () => {
    const { r, clock, mw } = setup();
    const req = {
      method: "GET",
      baseUrl: "/api/students",
      route: { path: "/:id" },
      originalUrl: "/api/students/123"
    };
    const res = fakeRes(404);

    mw(req, res, () => {});
    clock.t = 250;
    res.emit("finish");

    const out = lines(r);

    expect(
      out.includes('http_requests_total{method="GET",route="/api/students/:id",status="404"} 1')
    ).toBe(true);
    expect(
      out.includes('http_request_duration_seconds_sum{method="GET",route="/api/students/:id"} 0.25')
    ).toBe(true);
    expect(
      out.includes(
        'http_request_duration_seconds_bucket{method="GET",route="/api/students/:id",le="0.25"} 1'
      )
    ).toBe(true);
    expect(r.render().includes("123")).toBe(false);
  });

  it("tracks requests in flight", () => {
    const { r, mw } = setup();
    const [a, b] = [fakeRes(), fakeRes()];

    mw({ method: "GET" }, a, () => {});
    mw({ method: "GET" }, b, () => {});
    expect(lines(r).includes("http_requests_in_flight 2")).toBe(true);

    a.emit("finish");
    expect(lines(r).includes("http_requests_in_flight 1")).toBe(true);

    b.emit("close");
    expect(lines(r).includes("http_requests_in_flight 0")).toBe(true);
  });

  it("counts a request once, even if both finish and close are announced", () => {
    const { r, mw } = setup();
    const res = fakeRes();

    mw({ method: "GET" }, res, () => {});
    res.emit("finish");
    res.emit("close");

    expect(
      lines(r).includes('http_requests_total{method="GET",route="unmatched",status="200"} 1')
    ).toBe(true);
    expect(lines(r).includes("http_requests_in_flight 0")).toBe(true);
  });

  it("calls next at once, and files odd methods under OTHER", () => {
    const { r, mw } = setup();
    let calls = 0;
    const res = fakeRes(405);

    mw({ method: "BREW" }, res, () => (calls += 1));
    res.emit("finish");

    expect(calls).toBe(1);
    expect(
      lines(r).includes('http_requests_total{method="OTHER",route="unmatched",status="405"} 1')
    ).toBe(true);
  });

  it("serves the text format with the right content type", () => {
    const { r } = setup();
    const sent = {};
    const res = {
      set(k, v) {
        sent.type = [k, v];
        return res;
      },
      status(c) {
        sent.code = c;
        return res;
      },
      send(b) {
        sent.body = b;
        return res;
      }
    };

    metricsHandler(r)({}, res);

    expect(sent.code).toBe(200);
    expect(sent.type).toEqual(["Content-Type", "text/plain; version=0.0.4; charset=utf-8"]);
    expect(sent.body.includes("# TYPE http_requests_total counter")).toBe(true);
  });
});
