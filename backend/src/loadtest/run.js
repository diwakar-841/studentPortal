import http from "node:http";
import https from "node:https";
import { summarize, judge } from "./stats.js";

const clientFor = (url) => (url.protocol === "https:" ? https : http);

const once = (url, agent, timeoutMs, headers, now) =>
  new Promise((resolve) => {
    const started = now();

    const req = clientFor(url).request(
      url,
      { agent, headers, method: "GET", timeout: timeoutMs },
      (res) => {
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode, ms: now() - started }));
        res.on("error", () => resolve({ error: "response" }));
      }
    );

    req.on("timeout", () => {
      req.destroy();
      resolve({ error: "timeout" });
    });
    req.on("error", () => resolve({ error: "connection" }));
    req.end();
  });

export const runLoad = async ({
  url,
  connections = 10,
  durationMs = 10000,
  timeoutMs = 5000,
  headers = {},
  now = () => performance.now()
}) => {
  const target = new URL(url);

  if (!["http:", "https:"].includes(target.protocol)) throw new Error("url must be http or https");
  if (!Number.isInteger(connections) || connections < 1 || connections > 1000)
    throw new Error("connections must be 1 to 1000");
  if (!(durationMs > 0)) throw new Error("duration must be positive");

  const agent = new (clientFor(target).Agent)({ keepAlive: true, maxSockets: connections });
  const latencies = [];
  const statuses = {};
  let errors = 0;

  const started = now();
  const stopAt = started + durationMs;

  const user = async () => {
    while (now() < stopAt) {
      const result = await once(target, agent, timeoutMs, headers, now);

      if (result.error) errors += 1;
      else {
        latencies.push(result.ms);
        statuses[result.status] = (statuses[result.status] ?? 0) + 1;
      }
    }
  };

  await Promise.all(Array.from({ length: connections }, user));
  agent.destroy();

  return summarize({ latencies, statuses, errors, elapsedMs: now() - started });
};

const parseArgs = (argv) => {
  const out = {};

  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];

    if (!key.startsWith("--") || argv[i + 1] === undefined) throw new Error(`bad argument: ${key}`);

    out[key.slice(2)] = argv[i + 1];
  }

  return out;
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));

  if (!args.url) throw new Error("--url is required");

  const summary = await runLoad({
    url: args.url,
    connections: Number(args.connections ?? 10),
    durationMs: Number(args.duration ?? 10) * 1000,
    headers: args.token ? { authorization: `Bearer ${args.token}` } : {}
  });

  console.log(JSON.stringify(summary, null, 2));

  const broken = judge(summary, {
    maxP95Ms: Number(args["max-p95"] ?? Infinity),
    maxP99Ms: Number(args["max-p99"] ?? Infinity),
    maxErrorRate: Number(args["max-error-rate"] ?? 0.01),
    minRps: Number(args["min-rps"] ?? 0)
  });

  if (broken.length) {
    console.error(`FAILED:\n - ${broken.join("\n - ")}`);
    process.exit(1);
  }

  console.log("PASSED");
};

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(2);
  });
}
