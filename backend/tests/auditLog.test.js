import { describe, it, expect } from "vitest";
import { randomBytes, createHash } from "node:crypto";
import { createAuditLog, GENESIS, AuditError } from "../src/audit/auditLog.js";
import { ACTIONS, isAction } from "../src/audit/actions.js";
import { createMemoryAuditStore } from "./helpers/memoryAuditStore.js";

const START = Date.UTC(2026, 11, 7, 6, 0, 0);

const newKey = () => randomBytes(32).toString("base64");

const code = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error.code ?? error.message;
  }

  return null;
};

const setup = (settings = {}) => {
  const clock = { time: START };
  const store = createMemoryAuditStore();
  const key = newKey();
  const log = createAuditLog({ store, key, now: () => clock.time, ...settings });

  return { clock, store, key, log, tick: (ms = 1000) => (clock.time += ms) };
};

const admin = { id: "admin-1", role: "admin", ip: "10.0.0.5" };

const fill = async (w, count) => {
  for (let i = 1; i <= count; i += 1) {
    w.tick();
    await w.log.record({
      actor: admin,
      action: i % 2 ? ACTIONS.STUDENT_DELETED : ACTIONS.STUDENT_RESTORED,
      target: { type: "student", id: `s${i}` },
      details: { n: i }
    });
  }
};

describe("the list of actions", () => {
  it("knows its own actions and nothing else", () => {
    for (const action of Object.values(ACTIONS)) expect(isAction(action)).toBe(true);

    for (const bad of ["mfa.enable", "", undefined, null, 5, {}, "constructor", "__proto__"])
      expect(isAction(bad)).toBe(false);
  });
});

describe("recording", () => {
  it("makes entry number 1 from the genesis hash, and links the next one to it", async () => {
    const w = setup();

    const first = await w.log.record({
      actor: admin,
      action: ACTIONS.STUDENT_DELETED,
      target: { type: "student", id: "s1" },
      details: { reason: "duplicate" }
    });
    w.tick();
    const second = await w.log.record({
      actor: admin,
      action: ACTIONS.STUDENT_RESTORED,
      target: { type: "student", id: "s1" }
    });

    expect(first).toMatchObject({
      seq: 1,
      at: START,
      action: "student.deleted",
      outcome: "success",
      prev: GENESIS
    });
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.details).toEqual({ reason: "duplicate" });

    expect(second.seq).toBe(2);
    expect(second.prev).toBe(first.hash);
    expect(second.hash).not.toBe(first.hash);
    expect(await w.log.head()).toEqual({ seq: 2, hash: second.hash });
  });

  it("refuses an action or outcome it does not know", async () => {
    const w = setup();

    expect(await code(() => w.log.record({ action: "mfa.enable" }))).toBe("UNKNOWN_ACTION");
    expect(await code(() => w.log.record({ action: undefined }))).toBe("UNKNOWN_ACTION");
    expect(await code(() => w.log.record({ action: ACTIONS.AUTH_LOGIN, outcome: "great" }))).toBe(
      "UNKNOWN_OUTCOME"
    );
    expect(await w.log.head()).toBeNull();
  });

  it("accepts the three outcomes", async () => {
    const w = setup();

    for (const outcome of ["success", "failure", "denied"])
      expect((await w.log.record({ action: ACTIONS.AUTH_LOGIN, outcome })).outcome).toBe(outcome);
  });

  it("stores who and what in a tidy form", async () => {
    const w = setup();

    const entry = await w.log.record({
      actor: { id: 42, role: "admin\n", ip: "::ffff:10.0.0.5", extra: "ignored" },
      action: ACTIONS.USER_ROLE_CHANGED,
      target: { type: "user", id: 7 }
    });

    expect(entry.actor).toEqual({ id: "42", role: "admin ", ip: "::ffff:10.0.0.5" });
    expect(entry.target).toEqual({ type: "user", id: "7" });
  });

  it("copes with no actor, no target, and odd ones", async () => {
    const w = setup();

    const bare = await w.log.record({ action: ACTIONS.AUDIT_VERIFIED });
    expect(bare.actor).toBeNull();
    expect(bare.target).toBeNull();
    expect(bare.details).toEqual({});

    const odd = await w.log.record({
      actor: "ana",
      action: ACTIONS.AUTH_LOGIN,
      target: { id: "x" }
    });
    expect(odd.actor).toBeNull();
    expect(odd.target).toBeNull();

    const anonymous = await w.log.record({
      actor: { id: null, role: null, ip: "1.2.3.4" },
      action: ACTIONS.AUTH_LOGIN,
      outcome: "failure"
    });
    expect(anonymous.actor).toEqual({ id: null, role: null, ip: "1.2.3.4" });
  });

  it("cuts long text, so one request cannot fill the database", async () => {
    const w = setup();

    const entry = await w.log.record({
      actor: { id: "x".repeat(500), role: "r".repeat(500), ip: "i".repeat(500) },
      action: ACTIONS.AUTH_LOGIN,
      target: { type: "t".repeat(500), id: "y".repeat(500) }
    });

    expect(entry.actor.id).toHaveLength(64);
    expect(entry.actor.role).toHaveLength(32);
    expect(entry.actor.ip).toHaveLength(45);
    expect(entry.target.type).toHaveLength(32);
    expect(entry.target.id).toHaveLength(64);
  });

  it("never lets a secret reach the store", async () => {
    const w = setup();

    await w.log.record({
      action: ACTIONS.AUTH_PASSWORD_CHANGED,
      actor: admin,
      details: {
        password: "hunter2",
        newPassword: "hunter3",
        refreshToken: "abc.def.ghi",
        totpCode: "123456",
        reason: "user asked"
      }
    });

    const stored = JSON.stringify(w.store.entries);

    for (const secret of ["hunter2", "hunter3", "abc.def.ghi", "123456"])
      expect(stored.includes(secret)).toBe(false);
    expect(w.store.entries[0].details).toEqual({
      password: "[redacted]",
      newPassword: "[redacted]",
      refreshToken: "[redacted]",
      totpCode: "[redacted]",
      reason: "user asked"
    });
  });

  it("gives every writer its own number when many write at once", async () => {
    const w = setup();

    const entries = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        w.log.record({ action: ACTIONS.AUTH_LOGIN, actor: { id: `u${i}` } })
      )
    );

    expect(entries.map((e) => e.seq).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await w.log.verify()).ok).toBe(true);
  });

  it("gives up with a clear error when it can never get a number", async () => {
    let attempts = 0;
    const store = { ...createMemoryAuditStore(), append: async () => (attempts += 1) && false };
    const log = createAuditLog({ store, key: newKey(), maxRetries: 3 });

    expect(await code(() => log.record({ action: ACTIONS.AUTH_LOGIN }))).toBe("AUDIT_BUSY");
    expect(attempts).toBe(3);
  });

  it("tryRecord never throws: it logs and returns null", async () => {
    const logged = [];
    const store = {
      ...createMemoryAuditStore(),
      append: async () => {
        throw new Error("database down");
      }
    };
    const log = createAuditLog({
      store,
      key: newKey(),
      logger: { error: (...args) => logged.push(args) }
    });

    expect(await log.tryRecord({ action: ACTIONS.AUTH_LOGIN })).toBeNull();
    expect(await log.tryRecord({ action: "not.an.action" })).toBeNull();
    expect(logged).toHaveLength(2);
    expect(logged[0][1]).toBe("audit entry could not be recorded");

    const ok = setup();
    expect((await ok.log.tryRecord({ action: ACTIONS.AUTH_LOGIN })).seq).toBe(1);
  });

  it("insists on a 32-byte key, and the key changes every hash", async () => {
    expect(() => createAuditLog({ store: createMemoryAuditStore(), key: undefined })).toThrow(
      "32 bytes"
    );
    expect(() => createAuditLog({ store: createMemoryAuditStore(), key: "c2hvcnQ=" })).toThrow(
      "32 bytes"
    );

    const a = setup();
    const b = setup();

    const first = await a.log.record({ action: ACTIONS.AUTH_LOGIN });
    const second = await b.log.record({ action: ACTIONS.AUTH_LOGIN });

    expect(first.hash).not.toBe(second.hash);
  });
});

describe("verifying the chain", () => {
  it("accepts an empty log and a long untouched one, across several pages", async () => {
    const empty = setup();
    expect(await empty.log.verify()).toEqual({ ok: true, checked: 0, head: null });

    const w = setup();
    await fill(w, 30);

    const result = await w.log.verify({ batch: 7 });

    expect(result).toMatchObject({ ok: true, checked: 30 });
    expect(result.head).toEqual(await w.log.head());
  });

  it("catches a changed entry, whichever part was changed, and says where", async () => {
    const changes = {
      details: (e) => (e.details = { n: 999 }),
      actor: (e) => (e.actor = { id: "someone-else", role: "admin", ip: "10.0.0.5" }),
      action: (e) => (e.action = ACTIONS.STUDENT_RESTORED),
      target: (e) => (e.target = { type: "student", id: "other" }),
      outcome: (e) => (e.outcome = "failure"),
      at: (e) => (e.at += 1)
    };

    for (const [part, change] of Object.entries(changes)) {
      const w = setup();
      await fill(w, 8);

      change(w.store.entries[4]);

      const result = await w.log.verify();

      expect(`${part}: ${result.reason} at ${result.seq}`).toBe(`${part}: HASH_MISMATCH at 5`);
      expect(result.checked).toBe(4);
    }
  });

  it("catches a hash recomputed WITHOUT the key, which is all an attacker has", async () => {
    const w = setup();
    await fill(w, 6);

    const e = w.store.entries[2];
    e.details = { n: 999 };
    e.hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");

    expect(await w.log.verify()).toMatchObject({ ok: false, reason: "HASH_MISMATCH", seq: 3 });
  });

  it("catches an attacker who HAS the key and fixes up only the entries they touched", async () => {
    const w = setup();
    await fill(w, 6);

    const changed = w.store.entries[2];
    changed.details = { n: 999 };
    changed.hash = w.log.hashEntry(changed);
    w.store.entries[3].prev = changed.hash;

    expect(await w.log.verify()).toMatchObject({
      ok: false,
      reason: "HASH_MISMATCH",
      seq: 4,
      checked: 3
    });
  });

  it("catches an entry that was removed", async () => {
    const middle = setup();
    await fill(middle, 8);
    middle.store.entries.splice(3, 1);
    expect(await middle.log.verify()).toMatchObject({
      ok: false,
      reason: "GAP",
      seq: 4,
      checked: 3
    });

    const first = setup();
    await fill(first, 4);
    first.store.entries.splice(0, 1);
    expect(await first.log.verify()).toMatchObject({
      ok: false,
      reason: "GAP",
      seq: 1,
      checked: 0
    });
  });

  it("catches an entry that was invented, or whose link was changed", async () => {
    const forged = setup();
    await fill(forged, 5);
    forged.store.entries[2] = {
      ...forged.store.entries[2],
      action: ACTIONS.STUDENT_RESTORED,
      hash: "f".repeat(64)
    };
    expect(await forged.log.verify()).toMatchObject({ ok: false, reason: "HASH_MISMATCH", seq: 3 });

    const relinked = setup();
    await fill(relinked, 5);
    relinked.store.entries[3].prev = GENESIS;
    expect(await relinked.log.verify()).toMatchObject({ ok: false, reason: "BAD_LINK", seq: 4 });
  });

  it("catches entries that were put in the wrong order", async () => {
    const w = setup();
    await fill(w, 5);

    const [a, b] = [w.store.entries[1], w.store.entries[2]];
    [a.seq, b.seq] = [b.seq, a.seq];

    expect((await w.log.verify()).ok).toBe(false);
  });

  it("notices a cut-off tail only with a saved anchor", async () => {
    const w = setup();
    await fill(w, 10);

    const anchor = await w.log.head();

    w.store.entries.splice(7, 3);

    expect((await w.log.verify()).ok).toBe(true);
    expect(await w.log.verify({ anchor })).toMatchObject({
      ok: false,
      reason: "TRUNCATED",
      seq: 7
    });
  });

  it("notices a whole chain rewritten, even by someone who has the key, with a saved anchor", async () => {
    const w = setup();
    await fill(w, 6);

    const anchor = await w.log.head();

    w.store.entries.length = 0;
    const rebuilt = createAuditLog({ store: w.store, key: w.key, now: () => START });
    for (let i = 1; i <= 6; i += 1)
      await rebuilt.record({ actor: admin, action: ACTIONS.AUTH_LOGIN, details: { n: i } });

    expect((await w.log.verify()).ok).toBe(true);
    expect(await w.log.verify({ anchor })).toMatchObject({
      ok: false,
      reason: "ANCHOR_MISMATCH",
      seq: 6
    });
  });

  it("accepts the anchor of an honest log, including after it has grown", async () => {
    const w = setup();
    await fill(w, 5);

    const anchor = await w.log.head();
    await fill(w, 3);

    expect(await w.log.verify({ anchor })).toMatchObject({ ok: true, checked: 8 });
  });

  it("can continue from an earlier verified head, and checks only the new entries", async () => {
    const w = setup();
    await fill(w, 10);

    const since = (await w.log.verify()).head;
    await fill(w, 5);

    expect(await w.log.verify({ since })).toMatchObject({ ok: true, checked: 5 });

    const original = w.store.entries[12].details;

    w.store.entries[12].details = { n: 0 };
    expect(await w.log.verify({ since })).toMatchObject({
      ok: false,
      reason: "HASH_MISMATCH",
      seq: 13
    });

    w.store.entries[12].details = original;
    w.store.entries[2].details = { n: 0 };
    expect((await w.log.verify({ since })).ok).toBe(true);
    expect(await w.log.verify()).toMatchObject({ ok: false, seq: 3 });
  });

  it("refuses a checkpoint that does not match the log", async () => {
    const w = setup();
    await fill(w, 6);

    const since = (await w.log.verify()).head;

    expect(await w.log.verify({ since: { seq: since.seq, hash: "0".repeat(64) } })).toMatchObject({
      ok: false,
      reason: "SINCE_MISMATCH"
    });
    expect(await w.log.verify({ since: { seq: 99, hash: since.hash } })).toMatchObject({
      ok: false,
      reason: "SINCE_MISMATCH"
    });

    w.store.entries[5].details = { n: 0 };
    expect(await w.log.verify({ since })).toMatchObject({ ok: false, reason: "SINCE_MISMATCH" });

    w.store.entries[5].details = { n: 6 };
    expect((await w.log.verify({ since })).ok).toBe(true);

    w.store.entries[5].hash = "f".repeat(64);
    expect(await w.log.verify({ since })).toMatchObject({ ok: false, reason: "SINCE_MISMATCH" });
  });
});

describe("reading the log", () => {
  it("lists newest first and pages with nextBefore", async () => {
    const w = setup();
    await fill(w, 8);

    const page1 = await w.log.list({ limit: 3 });
    expect(page1.entries.map((e) => e.seq)).toEqual([8, 7, 6]);
    expect(page1.nextBefore).toBe(6);

    const page2 = await w.log.list({ limit: 3, beforeSeq: page1.nextBefore });
    expect(page2.entries.map((e) => e.seq)).toEqual([5, 4, 3]);

    const page3 = await w.log.list({ limit: 3, beforeSeq: page2.nextBefore });
    expect(page3.entries.map((e) => e.seq)).toEqual([2, 1]);
    expect(page3.nextBefore).toBeNull();

    expect((await w.log.list({})).entries).toHaveLength(8);
    expect((await w.log.list({ limit: 8 })).nextBefore).toBeNull();
  });

  it("filters by actor, action, target, outcome and time", async () => {
    const w = setup();
    await fill(w, 6);
    await w.log.record({ actor: { id: "admin-2" }, action: ACTIONS.AUTH_LOGIN, outcome: "denied" });

    const seqs = async (filter) => (await w.log.list(filter)).entries.map((e) => e.seq);

    expect(await seqs({ actorId: "admin-2" })).toEqual([7]);
    expect(await seqs({ action: ACTIONS.STUDENT_DELETED })).toEqual([5, 3, 1]);
    expect(await seqs({ targetType: "student", targetId: "s4" })).toEqual([4]);
    expect(await seqs({ outcome: "denied" })).toEqual([7]);
    expect(await seqs({ from: START + 2000, to: START + 4000 })).toEqual([4, 3, 2]);
    expect(
      await seqs({ action: ACTIONS.STUDENT_RESTORED, actorId: "admin-1", beforeSeq: 5 })
    ).toEqual([4, 2]);
  });

  it("ignores filters that were left out or empty", async () => {
    const w = setup();
    await fill(w, 3);

    expect((await w.log.list({ actorId: undefined, action: null })).entries).toHaveLength(3);
  });

  it("refuses filters that are not what they should be", async () => {
    const w = setup();

    const bad = [
      { surprise: 1 },
      { actorId: { $ne: null } },
      { actorId: ["a"] },
      { actorId: "" },
      { actorId: "x".repeat(65) },
      { action: "not.an.action" },
      { outcome: "great" },
      { limit: 0 },
      { limit: 201 },
      { limit: 1.5 },
      { limit: "5" },
      { beforeSeq: 0 },
      { beforeSeq: -3 },
      { from: "yesterday" },
      { to: NaN }
    ];

    for (const filter of bad) {
      const error = await (async () => {
        try {
          await w.log.list(filter);
        } catch (e) {
          return e;
        }
      })();

      expect(error instanceof AuditError).toBe(true);
      expect(error.code).toBe("BAD_FILTER");
      expect(error.statusCode).toBe(400);
    }

    expect(await code(() => w.log.list(null))).toBe("BAD_FILTER");
    expect(await code(() => w.log.list([]))).toBe("BAD_FILTER");
  });
});
