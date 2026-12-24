import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { createAuditLog } from "../src/audit/auditLog.js";
import { ACTIONS } from "../src/audit/actions.js";
import { check, parseAnchor } from "../src/audit/anchor.js";
import { createMemoryAuditStore } from "./helpers/memoryAuditStore.js";

const admin = { id: "admin-1", role: "admin", ip: "10.0.0.5" };

const setup = () => {
  let time = Date.UTC(2026, 11, 7, 6, 0, 0);
  const store = createMemoryAuditStore();
  const audit = createAuditLog({
    store,
    key: randomBytes(32).toString("base64"),
    now: () => (time += 1000)
  });

  const add = async (count) => {
    for (let i = 0; i < count; i += 1) {
      await audit.record({
        actor: admin,
        action: ACTIONS.STUDENT_DELETED,
        target: { type: "student", id: `s${i}` }
      });
    }
  };

  return { store, audit, add };
};

describe("first run and later runs", () => {
  it("first run checks everything and returns the newest entry as the anchor", async () => {
    const w = setup();
    await w.add(5);

    const result = await check({ audit: w.audit });

    expect(result.ok).toBe(true);
    expect(result.checked).toBe(5);
    expect(result.next.seq).toBe(5);
  });

  it("a later run checks only what is new", async () => {
    const w = setup();
    await w.add(5);
    const first = await check({ audit: w.audit });

    await w.add(3);
    const second = await check({ audit: w.audit, previous: first.next });

    expect(second.ok).toBe(true);
    expect(second.checked).toBe(3);
    expect(second.next.seq).toBe(8);
  });

  it("with nothing new it keeps the same anchor", async () => {
    const w = setup();
    await w.add(2);
    const first = await check({ audit: w.audit });
    const again = await check({ audit: w.audit, previous: first.next });

    expect(again.ok).toBe(true);
    expect(again.checked).toBe(0);
    expect(again.next).toEqual(first.next);
  });

  it("an empty log is fine and anchors nothing", async () => {
    const w = setup();
    const result = await check({ audit: w.audit });

    expect(result.ok).toBe(true);
    expect(result.next).toBe(null);
  });
});

describe("tampering", () => {
  it("an entry changed after it was anchored is caught, and nothing new is anchored", async () => {
    const w = setup();
    await w.add(5);
    const { next } = await check({ audit: w.audit });
    await w.add(2);

    w.store.entries[4].action = ACTIONS.STUDENT_RESTORED;

    const result = await check({ audit: w.audit, previous: next });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("SINCE_MISMATCH");
    expect(result.next).toBe(null);
  });

  it("an entry changed after the anchor is caught too", async () => {
    const w = setup();
    await w.add(3);
    const { next } = await check({ audit: w.audit });
    await w.add(3);

    w.store.entries[4].details = { forged: true };

    const result = await check({ audit: w.audit, previous: next });

    expect(result.ok).toBe(false);
    expect(result.seq).toBe(5);
  });

  it("deleting the newest entries is caught by the full check", async () => {
    const w = setup();
    await w.add(6);
    const { next } = await check({ audit: w.audit });

    w.store.entries.splice(3);

    const full = await check({ audit: w.audit, previous: next, full: true });
    expect(full.ok).toBe(false);
    expect(full.reason).toBe("TRUNCATED");

    const quick = await check({ audit: w.audit, previous: next });
    expect(quick.ok).toBe(false);
  });

  it("deleting an entry from the middle is caught", async () => {
    const w = setup();
    await w.add(6);

    w.store.entries.splice(2, 1);

    const result = await check({ audit: w.audit });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("GAP");
  });
});

describe("input", () => {
  it("parseAnchor accepts a good file and refuses the rest", () => {
    expect(parseAnchor('{"seq":4,"hash":"abc"}')).toEqual({ seq: 4, hash: "abc" });

    for (const bad of [
      "",
      "nope",
      "null",
      "[]",
      '{"seq":0,"hash":"a"}',
      '{"seq":"4","hash":"a"}',
      '{"seq":4}',
      '{"seq":4,"hash":""}'
    ]) {
      expect(() => parseAnchor(bad)).toThrow();
    }
  });

  it("check refuses a malformed previous anchor", async () => {
    const w = setup();
    let message = "";

    try {
      await check({ audit: w.audit, previous: { seq: -1, hash: "x" } });
    } catch (error) {
      message = error.message;
    }

    expect(message).toBe("previous anchor is malformed");
  });
});
