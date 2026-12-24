const withTimeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

export const createHealth = ({
  checks,
  timeoutMs = 2000,
  cacheMs = 1000,
  now = Date.now,
  logger = null
}) => {
  let draining = false;
  let cached = null;

  const run = async () => {
    const started = now();

    const results = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        const at = now();

        try {
          await withTimeout(Promise.resolve().then(check), timeoutMs);

          return { name, ok: true, ms: now() - at };
        } catch (error) {
          logger?.warn?.({ err: error, check: name }, "readiness check failed");

          return {
            name,
            ok: false,
            ms: now() - at,
            reason: error?.message === "timeout" ? "timeout" : "failed"
          };
        }
      })
    );

    const ok = results.every((result) => result.ok);

    return { ok, at: started, results };
  };

  const ready = async () => {
    if (draining) return { ok: false, status: 503, body: { status: "shutting_down" } };

    if (!cached || now() - cached.at >= cacheMs) {
      const pending = run();
      cached = { at: now(), promise: pending };
    }

    const result = await cached.promise;

    return {
      ok: result.ok,
      status: result.ok ? 200 : 503,
      body: {
        status: result.ok ? "ok" : "unavailable",
        checks: Object.fromEntries(
          result.results.map((r) => [
            r.name,
            r.ok ? { ok: true, ms: r.ms } : { ok: false, reason: r.reason }
          ])
        )
      }
    };
  };

  return {
    startDraining: () => {
      draining = true;
    },

    live: (req, res) => {
      res.status(200).json({ status: "ok" });
    },

    ready: async (req, res, next) => {
      try {
        const result = await ready();

        res.status(result.status).json(result.body);
      } catch (error) {
        next(error);
      }
    },

    check: ready
  };
};
