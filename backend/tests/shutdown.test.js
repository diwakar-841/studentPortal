import { describe, it, expect } from "vitest";
import { EventEmitter } from "node:events";
import { createShutdown, installProcessHandlers } from "../src/ops/shutdown.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const fakeServer = (over = {}) => {
  const log = [];

  return {
    log,
    close: (cb) => {
      log.push("close");
      setTimeout(() => cb(over.closeError), over.closeDelay ?? 0);
    },
    closeIdleConnections: () => log.push("idle"),
    closeAllConnections: () => log.push("all"),
    ...over.methods
  };
};

const setup = (over = {}) => {
  const events = [];
  const server = fakeServer(over.server);
  let exitCode = null;
  const exited = new Promise((resolve) => (over.resolve = resolve));

  const shutdown = createShutdown({
    server,
    steps: (over.steps ?? []).map((s) => ({
      name: s.name,
      close: async () => {
        events.push(`step:${s.name}`);
        return s.close?.();
      }
    })),
    beforeClose:
      over.beforeClose ??
      (async () => {
        events.push("beforeClose");
      }),
    timeoutMs: over.timeoutMs ?? 1000,
    stepTimeoutMs: over.stepTimeoutMs ?? 200,
    logger: over.logger ?? null,
    exit: (code) => {
      if (exitCode === null) exitCode = code;
      events.push(`exit:${code}`);
      over.resolve(code);
    }
  });

  return { shutdown, server, events, exited, code: () => exitCode };
};

describe("a clean shutdown", () => {
  it("goes in order: tell the platform, stop the server, close the dependencies, exit 0", async () => {
    const w = setup({ steps: [{ name: "queue" }, { name: "redis" }, { name: "mongo" }] });

    await w.shutdown("SIGTERM");

    expect(w.events).toEqual(["beforeClose", "step:queue", "step:redis", "step:mongo", "exit:0"]);
    expect(w.server.log).toEqual(["close", "idle"]);
  });

  it("does not close dependencies until the server has finished its requests", async () => {
    const w = setup({ server: { closeDelay: 60 }, steps: [{ name: "mongo" }] });
    const started = Date.now();

    await w.shutdown();

    expect(Date.now() - started >= 55).toBe(true);
    expect(w.events).toEqual(["beforeClose", "step:mongo", "exit:0"]);
  });

  it("works with no steps", async () => {
    const w = setup();

    await w.shutdown();

    expect(w.code()).toBe(0);
  });
});

describe("shutting down only once", () => {
  it("joins a second signal to the shutdown already running", async () => {
    const w = setup({ steps: [{ name: "mongo" }] });

    const a = w.shutdown("SIGTERM");
    const b = w.shutdown("SIGINT");

    await Promise.all([a, b]);

    expect(a === b).toBe(true);
    expect(w.events.filter((e) => e === "exit:0").length).toBe(1);
    expect(w.events.filter((e) => e === "step:mongo").length).toBe(1);
    expect(w.server.log.filter((e) => e === "close").length).toBe(1);
  });
});

describe("when something goes wrong", () => {
  it("keeps closing the other steps and exits 1 if one fails", async () => {
    const logged = [];
    const w = setup({
      logger: { info() {}, error: (...a) => logged.push(a) },
      steps: [
        {
          name: "queue",
          close: async () => {
            throw new Error("boom");
          }
        },
        { name: "mongo" }
      ]
    });

    await w.shutdown();

    expect(w.events).toEqual(["beforeClose", "step:queue", "step:mongo", "exit:1"]);
    expect(logged.length).toBe(1);
    expect(logged[0][0].step).toBe("queue");
  });

  it("gives up on a step that hangs, goes on, and exits 1", async () => {
    const w = setup({
      stepTimeoutMs: 30,
      steps: [{ name: "queue", close: () => new Promise(() => {}) }, { name: "mongo" }]
    });

    await w.shutdown();

    expect(w.events).toEqual(["beforeClose", "step:queue", "step:mongo", "exit:1"]);
  });

  it("cuts connections that will not finish, and exits 1", async () => {
    const w = setup({ stepTimeoutMs: 30, server: { closeDelay: 500 }, steps: [{ name: "mongo" }] });

    await w.shutdown();

    expect(w.server.log.includes("all")).toBe(true);
    expect(w.code()).toBe(1);
    expect(w.events.includes("step:mongo")).toBe(true);
  });

  it("exits 1 when the server reports an error while closing", async () => {
    const w = setup({ server: { closeError: new Error("not running") } });

    await w.shutdown();

    expect(w.code()).toBe(1);
  });

  it("treats a server that something else already closed as closed", async () => {
    const w = setup({
      server: {
        closeError: Object.assign(new Error("Server is not running."), {
          code: "ERR_SERVER_NOT_RUNNING"
        })
      },
      steps: [{ name: "mongo" }]
    });

    await w.shutdown();

    expect(w.code()).toBe(0);
    expect(w.events).toEqual(["beforeClose", "step:mongo", "exit:0"]);
  });

  it("still closes the server if the beforeClose step fails", async () => {
    const w = setup({
      beforeClose: async () => {
        throw new Error("x");
      },
      steps: [{ name: "mongo" }]
    });

    await w.shutdown();

    expect(w.server.log[0]).toBe("close");
    expect(w.events).toEqual(["step:mongo", "exit:1"]);
  });

  it("leaves by force when the whole thing takes too long", async () => {
    const w = setup({
      timeoutMs: 40,
      stepTimeoutMs: 120000,
      steps: [{ name: "stuck", close: () => new Promise(() => {}) }]
    });

    w.shutdown();
    const code = await w.exited;

    expect(code).toBe(1);
    expect(w.events.includes("exit:1")).toBe(true);
  });

  it("does not force an exit after a clean shutdown", async () => {
    const w = setup({ timeoutMs: 60 });

    await w.shutdown();
    await wait(120);

    expect(w.events.filter((e) => e.startsWith("exit")).length).toBe(1);
  });
});

describe("process signals", () => {
  const wire = () => {
    const proc = new EventEmitter();
    const calls = [];
    const logged = [];

    installProcessHandlers({
      shutdown: (reason) => calls.push(reason),
      proc,
      logger: { fatal: (...a) => logged.push(a) }
    });

    return { proc, calls, logged };
  };

  it("shuts down on SIGTERM and SIGINT", () => {
    const { proc, calls } = wire();

    proc.emit("SIGTERM");
    proc.emit("SIGINT");

    expect(calls).toEqual(["SIGTERM", "SIGINT"]);
  });

  it("logs and shuts down on an uncaught exception or an unhandled rejection", () => {
    const { proc, calls, logged } = wire();

    proc.emit("uncaughtException", new Error("a"));
    proc.emit("unhandledRejection", new Error("b"));

    expect(calls).toEqual(["uncaughtException", "unhandledRejection"]);
    expect(logged.length).toBe(2);
  });
});
