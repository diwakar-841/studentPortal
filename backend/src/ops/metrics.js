const NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const escapeValue = (value) =>
  String(value).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
const escapeHelp = (text) => String(text).replace(/\\/g, "\\\\").replace(/\n/g, "\\n");

const labelText = (names, values, extra = "") => {
  const parts = names.map((name, i) => `${name}="${escapeValue(values[i])}"`);

  if (extra) parts.push(extra);

  return parts.length ? `{${parts.join(",")}}` : "";
};

export const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export const createRegistry = ({ maxSeries = 500 } = {}) => {
  const metrics = new Map();
  let dropped = 0;

  const declare = (type, name, help, labelNames, extra = {}) => {
    if (!NAME.test(name)) throw new Error(`bad metric name: ${name}`);
    if (metrics.has(name)) throw new Error(`metric already exists: ${name}`);
    for (const label of labelNames)
      if (!LABEL.test(label) || label.startsWith("__") || label === "le")
        throw new Error(`bad label name: ${label}`);

    const metric = { type, name, help, labelNames, series: new Map(), ...extra };
    metrics.set(name, metric);

    return metric;
  };

  const seriesFor = (metric, labels, make) => {
    const values = metric.labelNames.map((name) => {
      if (!(name in labels)) throw new Error(`missing label ${name} for ${metric.name}`);

      return String(labels[name]);
    });

    for (const name of Object.keys(labels))
      if (!metric.labelNames.includes(name))
        throw new Error(`unknown label ${name} for ${metric.name}`);

    const id = JSON.stringify(values);
    let series = metric.series.get(id);

    if (!series) {
      if (metric.series.size >= maxSeries) {
        dropped += 1;
        return null;
      }

      series = { values, ...make() };
      metric.series.set(id, series);
    }

    return series;
  };

  const registry = {
    counter(name, help, labelNames = []) {
      const metric = declare("counter", name, help, labelNames);

      return {
        inc(labels = {}, amount = 1) {
          if (!Number.isFinite(amount) || amount < 0) throw new Error("a counter only goes up");

          const series = seriesFor(metric, labels, () => ({ value: 0 }));
          if (series) series.value += amount;
        }
      };
    },

    gauge(name, help, labelNames = []) {
      const metric = declare("gauge", name, help, labelNames);

      const change = (labels, fn) => {
        const series = seriesFor(metric, labels, () => ({ value: 0 }));
        if (series) series.value = fn(series.value);
      };

      return {
        set: (labels, value) => change(labels, () => value),
        inc: (labels = {}, amount = 1) => change(labels, (v) => v + amount),
        dec: (labels = {}, amount = 1) => change(labels, (v) => v - amount)
      };
    },

    histogram(name, help, labelNames = [], buckets = DEFAULT_BUCKETS) {
      if (
        buckets.length === 0 ||
        buckets.some((b, i) => !Number.isFinite(b) || (i > 0 && b <= buckets[i - 1]))
      )
        throw new Error("buckets must be increasing numbers");

      const metric = declare("histogram", name, help, labelNames, { buckets: [...buckets] });

      return {
        observe(labels, value) {
          if (!Number.isFinite(value) || value < 0) return;

          const series = seriesFor(metric, labels, () => ({
            counts: new Array(buckets.length).fill(0),
            sum: 0,
            count: 0
          }));
          if (!series) return;

          const index = buckets.findIndex((upper) => value <= upper);
          if (index !== -1) series.counts[index] += 1;

          series.sum += value;
          series.count += 1;
        }
      };
    },
    render() {
      const lines = [];

      for (const metric of metrics.values()) {
        lines.push(
          `# HELP ${metric.name} ${escapeHelp(metric.help)}`,
          `# TYPE ${metric.name} ${metric.type}`
        );

        for (const series of metric.series.values()) {
          if (metric.type !== "histogram") {
            lines.push(
              `${metric.name}${labelText(metric.labelNames, series.values)} ${series.value}`
            );
            continue;
          }

          let running = 0;

          metric.buckets.forEach((upper, i) => {
            running += series.counts[i];
            lines.push(
              `${metric.name}_bucket${labelText(metric.labelNames, series.values, `le="${upper}"`)} ${running}`
            );
          });

          lines.push(
            `${metric.name}_bucket${labelText(metric.labelNames, series.values, 'le="+Inf"')} ${series.count}`
          );
          lines.push(
            `${metric.name}_sum${labelText(metric.labelNames, series.values)} ${series.sum}`
          );
          lines.push(
            `${metric.name}_count${labelText(metric.labelNames, series.values)} ${series.count}`
          );
        }
      }

      lines.push(
        "# HELP metrics_dropped_samples_total Samples dropped because a metric had too many label combinations",
        "# TYPE metrics_dropped_samples_total counter",
        `metrics_dropped_samples_total ${dropped}`
      );

      return `${lines.join("\n")}\n`;
    }
  };

  return registry;
};

export const routeLabel = (req) => {
  if (!req.route) return "unmatched";

  const path = typeof req.route.path === "string" ? req.route.path : "unknown";

  return `${req.baseUrl ?? ""}${path}` || "/";
};

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

export const httpMetrics = (registry, { now = () => performance.now() } = {}) => {
  const requests = registry.counter("http_requests_total", "HTTP requests finished", [
    "method",
    "route",
    "status"
  ]);
  const duration = registry.histogram(
    "http_request_duration_seconds",
    "HTTP request duration in seconds",
    ["method", "route"]
  );
  const inflight = registry.gauge("http_requests_in_flight", "HTTP requests being handled now");

  return (req, res, next) => {
    const started = now();
    let done = false;

    inflight.inc();

    const end = () => {
      if (done) return;
      done = true;

      inflight.dec();

      const method = METHODS.has(req.method) ? req.method : "OTHER";
      const route = routeLabel(req);

      requests.inc({ method, route, status: String(res.statusCode) });
      duration.observe({ method, route }, (now() - started) / 1000);
    };

    res.once("finish", end);
    res.once("close", end);

    next();
  };
};

export const metricsHandler = (registry) => (req, res) => {
  res
    .set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
    .status(200)
    .send(registry.render());
};
