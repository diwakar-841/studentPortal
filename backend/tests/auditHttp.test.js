import { describe, it, expect } from "vitest";
import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import { createAuditLog } from "../src/audit/auditLog.js";
import { ACTIONS } from "../src/audit/actions.js";
import { audited, outcomeFor } from "../src/audit/auditMiddleware.js";
import { createAuditHandlers } from "../src/audit/auditHandlers.js";
import { createMemoryAuditStore } from "./helpers/memoryAuditStore.js";

const START = Date.UTC(2026, 11, 7, 6, 0, 0);

const setup = () => {
  const clock = { time: START };
  const store = createMemoryAuditStore();
  const log = createAuditLog({
    store,
    key: randomBytes(32).toString("base64"),
    now: () => (clock.time += 1000)
  });

  return { store, log };
};

const fakeRes = (statusCode = 200) =>
  Object.assign(new EventEmitter(), {
    statusCode,
    body: undefined,
    json(value) {
      this.body = value;
      return this;
    }
  });

const fakeReq = (over = {}) => ({
  user: { userId: "admin-1", role: "admin" },
  ip: "10.0.0.5",
  params: {},
  query: {},
  body: {},
  ...over
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const run = async (middleware, req, status) => {
  const res = fakeRes(status);
  let nextCalls = 0;

  middleware(req, res, () => {
    nextCalls += 1;
  });

  res.emit("finish");
  await settle();

  return { res, nextCalls };
};

describe("choosing the outcome from the status", () => {
  it("success below 400, denied for 401 and 403, failure for the rest", () => {
    for (const status of [200, 201, 204, 302, 399]) expect(outcomeFor(status)).toBe("success");
    for (const status of [401, 403]) expect(outcomeFor(status)).toBe("denied");
    for (const status of [400, 404, 409, 422, 429, 500, 503])
      expect(outcomeFor(status)).toBe("failure");
  });
});

describe("the route middleware", () => {
  it("lets the request through at once, and records only after the response is sent", async () => {
    const w = setup();
    const middleware = audited(w.log, { action: ACTIONS.STUDENT_DELETED, targetType: "student" });

    const res = fakeRes(200);
    let nextCalls = 0;

    middleware(fakeReq({ params: { id: "s1" } }), res, () => (nextCalls += 1));
    await settle();

    expect(nextCalls).toBe(1);
    expect(w.store.entries).toHaveLength(0);

    res.emit("finish");
    await settle();

    expect(w.store.entries).toHaveLength(1);
  });

  it("records who, what, to what, and how it went", async () => {
    const w = setup();

    await run(
      audited(w.log, { action: ACTIONS.STUDENT_DELETED, targetType: "student" }),
      fakeReq({ params: { id: "s1" } }),
      200
    );

    expect(w.store.entries[0]).toMatchObject({
      seq: 1,
      action: "student.deleted",
      outcome: "success"
    });
    expect(w.store.entries[0].actor).toEqual({ id: "admin-1", role: "admin", ip: "10.0.0.5" });
    expect(w.store.entries[0].target).toEqual({ type: "student", id: "s1" });
    expect(w.store.entries[0].details).toEqual({ status: 200 });
  });

  it("marks a refused request as denied and a broken one as failure", async () => {
    const w = setup();
    const middleware = audited(w.log, { action: ACTIONS.STUDENT_DELETED, targetType: "student" });

    await run(middleware, fakeReq({ params: { id: "s1" } }), 403);
    await run(middleware, fakeReq({ params: { id: "s1" } }), 404);
    await run(middleware, fakeReq({ params: { id: "s1" } }), 500);

    expect(w.store.entries.map((e) => e.outcome)).toEqual(["denied", "failure", "failure"]);
    expect(w.store.entries.map((e) => e.details.status)).toEqual([403, 404, 500]);
  });

  it("records a visitor who is not signed in, with nothing invented", async () => {
    const w = setup();

    await run(audited(w.log, { action: ACTIONS.AUTH_LOGIN }), fakeReq({ user: undefined }), 401);

    expect(w.store.entries[0].actor).toEqual({ id: null, role: null, ip: "10.0.0.5" });
    expect(w.store.entries[0].target).toBeNull();
    expect(w.store.entries[0].outcome).toBe("denied");
  });

  it("can name the target and add facts of its own", async () => {
    const w = setup();

    const middleware = audited(w.log, {
      action: ACTIONS.USER_ROLE_CHANGED,
      targetType: "user",
      targetId: (req) => req.body.userId,
      details: (req) => ({ newRole: req.body.role })
    });

    await run(middleware, fakeReq({ body: { userId: "u9", role: "teacher" } }), 200);

    expect(w.store.entries[0].target).toEqual({ type: "user", id: "u9" });
    expect(w.store.entries[0].details).toEqual({ status: 200, newRole: "teacher" });
  });

  it("does not record the request body by itself", async () => {
    const w = setup();

    await run(
      audited(w.log, { action: ACTIONS.AUTH_PASSWORD_CHANGED }),
      fakeReq({ body: { password: "hunter2", newPassword: "hunter3" } }),
      200
    );

    expect(JSON.stringify(w.store.entries).includes("hunter")).toBe(false);
  });

  it("redacts secrets even when a details function adds them by mistake", async () => {
    const w = setup();

    await run(
      audited(w.log, {
        action: ACTIONS.AUTH_LOGIN,
        details: (req) => ({ password: req.body.password, user: req.body.email })
      }),
      fakeReq({ body: { password: "hunter2", email: "ana@example.com" } }),
      200
    );

    expect(JSON.stringify(w.store.entries).includes("hunter2")).toBe(false);
    expect(w.store.entries[0].details.user).toBe("ana@example.com");
  });

  it("still records when the details function breaks, and when the log is down it only logs", async () => {
    const w = setup();

    await run(
      audited(w.log, {
        action: ACTIONS.AUTH_LOGIN,
        details: () => {
          throw new Error("boom");
        }
      }),
      fakeReq(),
      200
    );
    expect(w.store.entries).toHaveLength(1);
    expect(w.store.entries[0].details).toEqual({ status: 200 });

    const logged = [];
    const broken = createAuditLog({
      store: {
        ...createMemoryAuditStore(),
        append: async () => {
          throw new Error("database down");
        }
      },
      key: randomBytes(32).toString("base64"),
      logger: { error: (...args) => logged.push(args) }
    });

    const { res, nextCalls } = await run(
      audited(broken, { action: ACTIONS.AUTH_LOGIN }),
      fakeReq(),
      200
    );

    expect(nextCalls).toBe(1);
    expect(res.statusCode).toBe(200);
    expect(logged).toHaveLength(1);
  });

  it("records once per request, however many times 'finish' is announced", async () => {
    const w = setup();
    const res = fakeRes(200);

    audited(w.log, { action: ACTIONS.AUTH_LOGIN })(fakeReq(), res, () => {});
    res.emit("finish");
    res.emit("finish");
    await settle();

    expect(w.store.entries).toHaveLength(1);
  });
});

describe("the routes an administrator uses to read the log", () => {
  const seed = async (w) => {
    for (let i = 1; i <= 7; i += 1)
      await w.log.record({
        actor: { id: i % 2 ? "u1" : "u2", role: "admin" },
        action: ACTIONS.STUDENT_DELETED,
        target: { type: "student", id: `s${i}` }
      });
  };

  const call = async (handler, req) => {
    const res = fakeRes();
    let error;

    await handler(req, res, (e) => (error = e));

    return { res, error };
  };

  it("lists with filters from the URL, and pages", async () => {
    const w = setup();
    await seed(w);
    const { list } = createAuditHandlers(w.log);

    const first = await call(list, fakeReq({ query: { limit: "3" } }));
    expect(first.res.body.entries.map((e) => e.seq)).toEqual([7, 6, 5]);
    expect(first.res.body.nextBefore).toBe(5);

    const second = await call(list, fakeReq({ query: { limit: "3", beforeSeq: "5" } }));
    expect(second.res.body.entries.map((e) => e.seq)).toEqual([4, 3, 2]);

    const filtered = await call(
      list,
      fakeReq({ query: { actorId: "u2", action: "student.deleted" } })
    );
    expect(filtered.res.body.entries.map((e) => e.seq)).toEqual([6, 4, 2]);
  });

  it("records that the log was read, and by whom, without recording the values searched for", async () => {
    const w = setup();
    await seed(w);

    await call(
      createAuditHandlers(w.log).list,
      fakeReq({ query: { actorId: "u2", limit: "2" }, user: { userId: "admin-9", role: "admin" } })
    );

    const last = w.store.entries[w.store.entries.length - 1];

    expect(last.action).toBe("audit.read");
    expect(last.actor.id).toBe("admin-9");
    expect(last.details).toEqual({ filters: "actorId,limit" });
  });

  it("answers a bad query with a 400 error, and records nothing", async () => {
    const w = setup();
    await seed(w);
    const { list } = createAuditHandlers(w.log);

    const bad = [
      { limit: "abc" },
      { limit: "-1" },
      { limit: "1e3" },
      { beforeSeq: "5.5" },
      { actorId: ["a", "b"] },
      { actorId: { $ne: "x" } },
      { action: "not.an.action" },
      { from: "yesterday" },
      { limit: "0" },
      { limit: "500" },
      { limit: ["3"] },
      { beforeSeq: ["5"] }
    ];

    for (const query of bad) {
      const { error, res } = await call(list, fakeReq({ query }));

      expect(error.code).toBe("BAD_FILTER");
      expect(error.statusCode).toBe(400);
      expect(res.body).toBeUndefined();
    }

    expect(w.store.entries).toHaveLength(7);
  });

  it("gives the head to save as an anchor", async () => {
    const w = setup();
    const { head } = createAuditHandlers(w.log);

    expect((await call(head, fakeReq())).res.body).toEqual({ head: null });

    await seed(w);

    expect((await call(head, fakeReq())).res.body).toEqual({ head: await w.log.head() });
  });

  it("verifies, with an anchor and from a checkpoint, and records the check", async () => {
    const w = setup();
    await seed(w);
    const { verify } = createAuditHandlers(w.log);
    const anchor = await w.log.head();

    const ok = await call(
      verify,
      fakeReq({ query: { anchorSeq: String(anchor.seq), anchorHash: anchor.hash } })
    );
    expect(ok.res.body).toMatchObject({ ok: true, checked: 7 });

    const since = await call(
      verify,
      fakeReq({ query: { sinceSeq: String(anchor.seq), sinceHash: anchor.hash } })
    );
    expect(since.res.body).toMatchObject({ ok: true, checked: 1 });

    const recorded = w.store.entries.filter((e) => e.action === "audit.verified");
    expect(recorded).toHaveLength(2);
    expect(recorded[0].details).toEqual({ ok: true, checked: 7, reason: null });
  });

  it("reports tampering, and records the failed check", async () => {
    const w = setup();
    await seed(w);
    const { verify } = createAuditHandlers(w.log);

    w.store.entries[2].details = { sneaky: true };

    const result = await call(verify, fakeReq());

    expect(result.res.body).toMatchObject({ ok: false, reason: "HASH_MISMATCH", seq: 3 });

    const recorded = w.store.entries[w.store.entries.length - 1];
    expect(recorded.action).toBe("audit.verified");
    expect(recorded.outcome).toBe("failure");
    expect(recorded.details).toEqual({ ok: false, checked: 2, reason: "HASH_MISMATCH" });
  });

  it("refuses half of a pair, and a hash that is not a hash", async () => {
    const w = setup();
    await seed(w);
    const { verify } = createAuditHandlers(w.log);

    for (const query of [
      { anchorSeq: "3" },
      { anchorHash: "a".repeat(64) },
      { anchorSeq: "3", anchorHash: "short" },
      { sinceSeq: "3", sinceHash: "G".repeat(64) },
      { anchorSeq: "x", anchorHash: "a".repeat(64) }
    ]) {
      expect((await call(verify, fakeReq({ query }))).error.statusCode).toBe(400);
    }
  });
});
