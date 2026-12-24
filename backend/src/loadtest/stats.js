export const percentile = (values, p) => {
  if (!Array.isArray(values) || values.length === 0) return null;
  if (!(p >= 0 && p <= 100)) throw new RangeError("p must be between 0 and 100");

  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));

  return sorted[rank - 1];
};

export const summarize = ({ latencies, statuses, errors, elapsedMs }) => {
  const total = latencies.length + errors;
  const failed =
    errors +
    Object.entries(statuses).reduce(
      (sum, [code, count]) => sum + (Number(code) >= 500 ? count : 0),
      0
    );

  return {
    requests: total,
    seconds: elapsedMs / 1000,
    rps: elapsedMs > 0 ? total / (elapsedMs / 1000) : 0,
    errors,
    statuses,
    errorRate: total === 0 ? 0 : failed / total,
    latencyMs: {
      min: percentile(latencies, 0),
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
      max: percentile(latencies, 100)
    }
  };
};

export const judge = (
  summary,
  { maxP95Ms = Infinity, maxP99Ms = Infinity, maxErrorRate = 0.01, minRps = 0 } = {}
) => {
  const broken = [];

  if (summary.requests === 0) return ["no requests were completed"];

  if (summary.latencyMs.p95 !== null && summary.latencyMs.p95 > maxP95Ms)
    broken.push(`p95 ${summary.latencyMs.p95.toFixed(1)} ms is above ${maxP95Ms} ms`);
  if (summary.latencyMs.p99 !== null && summary.latencyMs.p99 > maxP99Ms)
    broken.push(`p99 ${summary.latencyMs.p99.toFixed(1)} ms is above ${maxP99Ms} ms`);
  if (summary.errorRate > maxErrorRate)
    broken.push(
      `error rate ${(summary.errorRate * 100).toFixed(2)}% is above ${(maxErrorRate * 100).toFixed(2)}%`
    );
  if (summary.rps < minRps) broken.push(`${summary.rps.toFixed(1)} requests/s is below ${minRps}`);

  return broken;
};
