const withTimeout = (promise, ms, label) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);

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

export const createShutdown = ({
  server,
  steps = [],
  beforeClose = () => {},
  timeoutMs = 25000,
  stepTimeoutMs = 8000,
  logger = null,
  exit = (code) => process.exit(code)
}) => {
  let started = null;

  const stopServer = () =>
    new Promise((resolve, reject) => {
      server.close((error) =>
        error && error.code !== "ERR_SERVER_NOT_RUNNING" ? reject(error) : resolve()
      );

      server.closeIdleConnections?.();
    });

  const run = async (reason) => {
    let clean = true;
    logger?.info?.({ reason }, "shutting down");

    const hard = setTimeout(() => {
      logger?.error?.("shutdown took too long, forcing exit");
      exit(1);
    }, timeoutMs);
    hard.unref?.();

    try {
      await beforeClose();
    } catch (error) {
      clean = false;
      logger?.error?.({ err: error }, "beforeClose failed");
    }

    try {
      await withTimeout(stopServer(), stepTimeoutMs, "http server");
    } catch (error) {
      clean = false;
      logger?.error?.({ err: error }, "http server did not close in time");
      server.closeAllConnections?.();
    }

    for (const step of steps) {
      try {
        await withTimeout(Promise.resolve().then(step.close), stepTimeoutMs, step.name);
        logger?.info?.({ step: step.name }, "closed");
      } catch (error) {
        clean = false;
        logger?.error?.({ err: error, step: step.name }, "could not close cleanly");
      }
    }

    clearTimeout(hard);
    exit(clean ? 0 : 1);
  };

  return (reason = "shutdown") => {
    started ??= run(reason);

    return started;
  };
};

export const installProcessHandlers = ({ shutdown, proc = process, logger = null }) => {
  proc.on("SIGTERM", () => shutdown("SIGTERM"));
  proc.on("SIGINT", () => shutdown("SIGINT"));

  proc.on("uncaughtException", (error) => {
    logger?.fatal?.({ err: error }, "uncaught exception");
    shutdown("uncaughtException");
  });

  proc.on("unhandledRejection", (error) => {
    logger?.fatal?.({ err: error }, "unhandled rejection");
    shutdown("unhandledRejection");
  });
};
